import { useMutation } from "convex/react";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { errorMessage } from "./errors";
import type { LatLng } from "./draft";
import {
  arrival,
  discard,
  isActive,
  isWaiting,
  leave,
  listLocalVisits,
  markMissed,
  needsSync,
  patchReport,
  putLocalVisits,
  removeLocalVisitIf,
  saveReport,
  syncWork,
  updateLocalVisit,
  withLeftLocation,
  withoutUploads,
  type CheckIn,
  type LocalVisit,
  type ReportDraft,
} from "./localVisit";
import type { Me } from "./me";
import { photoBytes, PhotoReadError } from "./outbox";
import { drainQueue, STORAGE_ERROR, uploadStoredPhoto } from "./sync";
import { useUploadQueue } from "./useUploadQueue";
import { uploadVisit } from "./visitUpload";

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
   * that client and that photo of the storefront. Rejects with a message to show; false if
   * there turned out to be a visit to finish first, and nothing was done.
   */
  arrive: (checkIn: CheckIn) => Promise<boolean>;
  /** "Terminar visita": saves the time. Where they are is the first thing its report asks. */
  leave: (id: string) => Promise<void>;
  /** Keeps where they are after leaving. Never fails: `saveReport` saves it again. */
  locateDeparture: (id: string, location: LatLng) => void;
  /** They left without tapping "Terminar visita". */
  markMissed: (id: string) => Promise<void>;
  discard: (id: string) => Promise<void>;
  /** Keeps what was typed in the report. Never fails: what matters is `saveReport`. */
  patchReport: (id: string, changes: Partial<ReportDraft>) => void;
  /** "Guardar reporte", for a report the wizard already checked, with where they were on leaving. */
  saveReport: (id: string, report: ReportDraft, leftLocation: LatLng | undefined) => Promise<void>;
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
 * without signal, and goes up right away if it can. What is waiting goes up
 * when the deliveries' does (`useUploadQueue`).
 */
export function VisitsOutboxProvider({ me, children }: { me: Me; children: ReactNode }) {
  const generateUploadUrl = useMutation(api.visits.generateUploadUrl);
  const recordVisit = useMutation(api.visits.record);
  const reportVisit = useMutation(api.visits.report);

  const [visits, setVisits] = useState<LocalVisit[] | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setVisits(await listLocalVisits(me._id));
    } catch {
      // Storage unavailable: nothing can be kept in it either.
      setVisits((current) => current ?? []);
    }
  }, [me._id]);

  const drain = useCallback(
    (canSync: () => boolean) =>
      drainQueue({
        // Read inside the lock: another tab may have just uploaded some.
        list: () => listLocalVisits(me._id),
        canSync,
        skip: (visit) => {
          const work = syncWork(visit);
          return !work.facts && !work.report && !work.remove;
        },
        upload: (visit) =>
          uploadVisit(visit, {
            record: recordVisit,
            report: reportVisit,
            uploadPhoto: (photo) => uploadStoredPhoto(photo, generateUploadUrl),
            update: updateLocalVisit,
          }),
        // Only once the server has all of it and nothing more can happen to
        // it; and not if they tapped something while it was going up.
        remove: (id) => removeLocalVisitIf(id, (v) => syncWork(v).remove),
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
    [me._id, generateUploadUrl, recordVisit, reportVisit, refresh],
  );

  const { saved, retry } = useUploadQueue({
    drain,
    refresh,
    hasPending: visits?.some(needsSync) ?? false,
  });

  /** One tap on one visit: saved, shown, and sent if there's signal. */
  const write = useCallback(
    async (id: string, change: (visit: LocalVisit) => LocalVisit) => {
      try {
        await updateLocalVisit(id, change);
      } catch {
        throw new Error(STORAGE_ERROR);
      }
      await saved();
    },
    [saved],
  );

  const arrive = useCallback(
    async (checkIn: CheckIn) => {
      let started: boolean;
      try {
        const toSave = arrival(await listLocalVisits(me._id), me._id, Date.now(), checkIn);
        // Null: the screen was behind, there is a visit to finish first.
        if (toSave) await putLocalVisits(toSave);
        started = toSave !== null;
      } catch {
        throw new Error(STORAGE_ERROR);
      }
      if (started) await saved();
      else await refresh();
      return started;
    },
    [me._id, refresh, saved],
  );

  const leaveVisit = useCallback((id: string) => write(id, (v) => leave(v, Date.now())), [write]);

  const locateDeparture = useCallback((id: string, location: LatLng) => {
    void updateLocalVisit(id, (v) => withLeftLocation(v, location)).catch(() => {});
  }, []);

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
    async (id: string, report: ReportDraft, leftLocation: LatLng | undefined) => {
      // Read now, while the photos are fresh: `PhotoReadError` if one can't be.
      const uploads = {
        storefront: { photo: await photoBytes(report.photos.storefront!) },
        ...(report.photos.card ? { card: { photo: await photoBytes(report.photos.card) } } : {}),
      };
      await write(id, (v) =>
        saveReport(leftLocation ? withLeftLocation(v, leftLocation) : v, report, uploads, Date.now()),
      );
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
      await retry();
    })();
  }, [me._id, retry]);

  const value = useMemo(
    (): VisitsOutbox => ({
      loaded: visits !== null,
      active: visits?.find(isActive),
      waiting: (visits ?? []).filter((v) => !isActive(v) && isWaiting(v)),
      uploadingId,
      refresh,
      arrive,
      leave: leaveVisit,
      locateDeparture,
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
      locateDeparture,
      markVisitMissed,
      discardVisit,
      patchVisitReport,
      saveVisitReport,
      syncNow,
    ],
  );
  return <VisitsOutboxContext.Provider value={value}>{children}</VisitsOutboxContext.Provider>;
}
