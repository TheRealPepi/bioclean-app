import { useConvexAuth, useMutation } from "convex/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "../../convex/_generated/api";
import { errorMessage } from "./errors";
import { getPosition } from "./geolocation";
import {
  canArrive,
  discard,
  factsKey,
  isActive,
  isWaiting,
  leave,
  listLocalVisits,
  markMissed,
  needsSync,
  newLocalVisit,
  patchReport,
  putLocalVisits,
  removeLocalVisitIf,
  saveReport,
  syncWork,
  updateLocalVisit,
  visitFacts,
  visitReportArgs,
  withLeftLocation,
  withoutUploads,
  type CheckIn,
  type LocalVisit,
  type ReportDraft,
} from "./localVisit";
import type { Me } from "./me";
import { photoBytes, PhotoReadError } from "./outbox";
import { drainQueue, RETRY_INTERVAL_MS, uploadStoredPhoto, withSyncLock } from "./sync";
import { useOnline } from "./useOnline";

/** Shown when a tap couldn't be saved on the phone: nothing happened, they can try again. */
export const STORAGE_ERROR =
  "No se pudo guardar en el teléfono. Revisa que tenga espacio libre e inténtalo de nuevo.";

// "Terminar visita" must never wait for the GPS: it gets a short while to answer, and a
// position from a moment ago is as good.
const LEFT_LOCATION_TIMEOUT_MS = 15_000;
const LEFT_LOCATION_MAX_AGE_MS = 30_000;

type VisitsOutbox = {
  /** False until the phone's visits were read: before that nobody knows if there's one going on. */
  loaded: boolean;
  /** The visit they're on or still have to report, if any. */
  active: LocalVisit | undefined;
  /** Visits they're done with whose data hasn't all reached the server, oldest first. */
  waiting: LocalVisit[];
  /** The waiting visit being uploaded right now. */
  uploadingId: string | null;
  /** Reads the phone's visits again (the report is edited without telling anyone here). */
  refresh: () => Promise<void>;
  /**
   * "Empezar visita", at the end of the check-in: the visit starts now, with
   * that client and at that position. Rejects with a message to show; false if
   * there turned out to be a visit to finish first, and nothing was done.
   */
  arrive: (checkIn: CheckIn) => Promise<boolean>;
  /** "Terminar visita": saves the time; where from is added if the phone finds out soon. */
  leave: (id: string) => Promise<void>;
  /** They left without tapping "Terminar visita". */
  markMissed: (id: string) => Promise<void>;
  discard: (id: string) => Promise<void>;
  /** Keeps what was typed in the report. Never fails: what matters is `saveReport`. */
  patchReport: (id: string, changes: Partial<ReportDraft>) => void;
  /** "Guardar reporte", for a report the wizard already checked. */
  saveReport: (id: string, report: ReportDraft) => Promise<void>;
  /** Uploads now, including reports that failed before. */
  syncNow: () => void;
};

const VisitsOutboxContext = createContext<VisitsOutbox | null>(null);

/** The salesperson's visits on this phone; null for everyone else. */
export function useVisitsOutbox(): VisitsOutbox | null {
  return useContext(VisitsOutboxContext);
}

/**
 * Keeps the salesperson's visits on the phone and tells the server about them:
 * each tap ("Empezar visita", "Terminar visita", "Guardar reporte"…) is saved here first, with or
 * without signal, and goes up right away if it can. Like the deliveries'
 * OutboxProvider, what is waiting also goes up when the app opens, when the
 * signal comes back, when they return to the app and every half minute.
 */
export function VisitsOutboxProvider({ me, children }: { me: Me; children: ReactNode }) {
  const online = useOnline();
  const { isAuthenticated } = useConvexAuth();
  const generateUploadUrl = useMutation(api.visits.generateUploadUrl);
  const recordVisit = useMutation(api.visits.record);
  const reportVisit = useMutation(api.visits.report);

  const [visits, setVisits] = useState<LocalVisit[] | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const canSync = online && isAuthenticated;
  const canSyncRef = useRef(canSync);
  useEffect(() => {
    canSyncRef.current = canSync;
  }, [canSync]);

  const refresh = useCallback(async () => {
    try {
      setVisits(await listLocalVisits(me._id));
    } catch {
      // Storage unavailable: nothing can be kept in it either.
      setVisits((current) => current ?? []);
    }
  }, [me._id]);

  useEffect(() => {
    void refresh();
    void navigator.storage?.persist?.().catch(() => {});
  }, [refresh]);

  const uploadVisit = useCallback(
    async (visit: LocalVisit) => {
      const work = syncWork(visit, Date.now());
      // What was sent, not what the visit is by the time the server answers:
      // a tap in between still has to go up.
      const sentFacts = factsKey(visit);
      if (work.facts) {
        await recordVisit(visitFacts(visit));
        await updateLocalVisit(visit.id, (v) => ({ ...v, sentFacts }));
      }
      if (!work.report) return;

      // Each id is saved as soon as its photo is up, so a retry only uploads what's missing.
      let uploads = visit.uploads!;
      if (!uploads.storefront.photoId) {
        const photoId = await uploadStoredPhoto(uploads.storefront.photo, generateUploadUrl);
        uploads = { ...uploads, storefront: { ...uploads.storefront, photoId } };
        await updateLocalVisit(visit.id, (v) => ({ ...v, uploads }));
      }
      if (uploads.card && !uploads.card.photoId) {
        const photoId = await uploadStoredPhoto(uploads.card.photo, generateUploadUrl);
        uploads = { ...uploads, card: { ...uploads.card, photoId } };
        await updateLocalVisit(visit.id, (v) => ({ ...v, uploads }));
      }
      await reportVisit(visitReportArgs({ ...visit, uploads }));
      // The photos are on the server now: no need to keep them here.
      await updateLocalVisit(visit.id, (v) => ({ ...v, reportSent: true, uploads: undefined, sentFacts }));
    },
    [generateUploadUrl, recordVisit, reportVisit],
  );

  const running = useRef(false);
  const runAgain = useRef(false);

  const sync = useCallback(async () => {
    if (running.current) {
      runAgain.current = true;
      return;
    }
    running.current = true;
    try {
      await withSyncLock(() =>
        drainQueue({
          // Read inside the lock: another tab may have just uploaded some.
          list: () => listLocalVisits(me._id),
          canSync: () => canSyncRef.current,
          skip: (visit) => {
            const work = syncWork(visit, Date.now());
            return !work.facts && !work.report && !work.remove;
          },
          upload: uploadVisit,
          // Only once the server has all of it and nothing more can happen to
          // it; and not if they tapped something while it was going up.
          remove: (id) => removeLocalVisitIf(id, (v) => syncWork(v, Date.now()).remove),
          // Rejected by the server: kept on the phone for the salesperson to
          // retry, uploading the photos again in case they were the problem.
          markFailed: async (visit, e) => {
            await updateLocalVisit(visit.id, (v) => ({
              ...v,
              error: e instanceof PhotoReadError ? e.message : errorMessage(e),
              uploads: withoutUploads(v.uploads),
            }));
          },
          onItem: (visit) => setUploadingId(visit.id),
          afterItem: async () => {
            setUploadingId(null);
            await refresh();
          },
        }),
      );
    } catch {
      // Storage error; the next trigger tries again.
    } finally {
      running.current = false;
    }
    if (runAgain.current) {
      runAgain.current = false;
      void sync();
    }
  }, [me._id, uploadVisit, refresh]);

  // On open and whenever the connection comes back.
  useEffect(() => {
    if (canSync) void sync();
  }, [canSync, sync]);

  // Retry periodically while something is waiting (e.g. an upload timed out).
  const hasPending = visits?.some(needsSync) ?? false;
  useEffect(() => {
    if (!canSync || !hasPending) return;
    const timer = setInterval(() => void sync(), RETRY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [canSync, hasPending, sync]);

  // When the salesperson comes back to the app (phones pause background tabs).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void refresh();
      if (canSyncRef.current) void sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh, sync]);

  /** One tap on one visit: saved, shown, and sent if there's signal. */
  const write = useCallback(
    async (id: string, change: (visit: LocalVisit) => LocalVisit) => {
      try {
        await updateLocalVisit(id, change);
      } catch {
        throw new Error(STORAGE_ERROR);
      }
      await refresh();
      if (canSyncRef.current) void sync();
    },
    [refresh, sync],
  );

  const arrive = useCallback(
    async (checkIn: CheckIn) => {
      const now = Date.now();
      const visit = newLocalVisit(me._id, now, checkIn);
      try {
        const current = (await listLocalVisits(me._id)).find(isActive);
        if (!canArrive(current)) {
          // The screen was behind: there is a visit to finish first.
          await refresh();
          return false;
        }
        // Arriving here says they left the place before, whenever that was.
        await putLocalVisits(current ? [markMissed(current, now), visit] : [visit]);
      } catch {
        throw new Error(STORAGE_ERROR);
      }
      await refresh();
      if (canSyncRef.current) void sync();
      return true;
    },
    [me._id, refresh, sync],
  );

  const leaveVisit = useCallback(
    async (id: string) => {
      await write(id, (v) => leave(v, Date.now()));
      void getPosition(LEFT_LOCATION_MAX_AGE_MS, LEFT_LOCATION_TIMEOUT_MS)
        .then((location) => write(id, (v) => withLeftLocation(v, location)))
        .catch(() => {
          // Saved without it: when they left is what matters.
        });
    },
    [write],
  );

  const markVisitMissed = useCallback(
    (id: string) => write(id, (v) => markMissed(v, Date.now())),
    [write],
  );

  const discardVisit = useCallback(
    (id: string) => write(id, (v) => discard(v, Date.now())),
    [write],
  );

  const patchVisitReport = useCallback((id: string, changes: Partial<ReportDraft>) => {
    void updateLocalVisit(id, (v) => patchReport(v, changes, Date.now())).catch(() => {});
  }, []);

  const saveVisitReport = useCallback(
    async (id: string, report: ReportDraft) => {
      // Read now, while the photos are fresh: `PhotoReadError` if one can't be.
      const uploads = {
        storefront: { photo: await photoBytes(report.photos.storefront!) },
        ...(report.photos.card ? { card: { photo: await photoBytes(report.photos.card) } } : {}),
      };
      await write(id, (v) => saveReport(v, report, uploads, Date.now()));
    },
    [write],
  );

  const syncNow = useCallback(() => {
    void (async () => {
      try {
        for (const visit of await listLocalVisits(me._id)) {
          if (visit.error) await updateLocalVisit(visit.id, (v) => ({ ...v, error: undefined }));
        }
      } catch {
        // ignore
      }
      await refresh();
      void sync();
    })();
  }, [me._id, refresh, sync]);

  const value = useMemo(
    (): VisitsOutbox => ({
      loaded: visits !== null,
      active: visits?.find(isActive),
      waiting: (visits ?? []).filter((v) => !isActive(v) && isWaiting(v)),
      uploadingId,
      refresh,
      arrive,
      leave: leaveVisit,
      markMissed: markVisitMissed,
      discard: discardVisit,
      patchReport: patchVisitReport,
      saveReport: saveVisitReport,
      syncNow,
    }),
    [
      visits,
      uploadingId,
      refresh,
      arrive,
      leaveVisit,
      markVisitMissed,
      discardVisit,
      patchVisitReport,
      saveVisitReport,
      syncNow,
    ],
  );
  return <VisitsOutboxContext.Provider value={value}>{children}</VisitsOutboxContext.Provider>;
}
