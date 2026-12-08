import { useConvexAuth } from "convex/react";
import { useCallback, useEffect, useRef } from "react";
import { RETRY_INTERVAL_MS, withSyncLock } from "./sync";
import { useOnline } from "./useOnline";

/**
 * When the phone's upload queues run, which is the same for both (deliveries
 * in OutboxProvider, visits in VisitsOutboxProvider): when the app opens, when
 * the signal comes back, when they return to the app, every half minute while
 * something is waiting, and right after a tap is saved. One run at a time; a
 * trigger that arrives during a run makes it run once more.
 */
export function useUploadQueue({
  drain,
  refresh,
  hasPending,
}: {
  /** Uploads what is waiting (`drainQueue`), for as long as `canSync()` says it can. */
  drain: (canSync: () => boolean) => Promise<void>;
  /** Reads again what is on the phone, to show it. */
  refresh: () => Promise<void>;
  /** Something is waiting that the queue has to come back to by itself. */
  hasPending: boolean;
}) {
  const online = useOnline();
  const { isAuthenticated } = useConvexAuth();

  const canSync = online && isAuthenticated;
  const canSyncRef = useRef(canSync);
  useEffect(() => {
    canSyncRef.current = canSync;
  }, [canSync]);

  useEffect(() => {
    void refresh();
    // Ask the browser not to clear this site's storage when the phone is low
    // on space (granted to installed apps on Android; iPhone keeps the data of
    // home-screen apps anyway).
    void navigator.storage?.persist?.().catch(() => {});
  }, [refresh]);

  const running = useRef(false);
  const runAgain = useRef(false);

  const sync = useCallback(async () => {
    if (running.current) {
      runAgain.current = true;
      return;
    }
    running.current = true;
    try {
      await withSyncLock(() => drain(() => canSyncRef.current));
    } catch {
      // Storage error; the next trigger tries again.
    } finally {
      running.current = false;
    }
    if (runAgain.current) {
      runAgain.current = false;
      void sync();
    }
  }, [drain]);

  // On open and whenever the connection comes back.
  useEffect(() => {
    if (canSync) void sync();
  }, [canSync, sync]);

  // Retry periodically while something is waiting (e.g. an upload timed out).
  useEffect(() => {
    if (!canSync || !hasPending) return;
    const timer = setInterval(() => void sync(), RETRY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [canSync, hasPending, sync]);

  // When they come back to the app (phones pause background tabs).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void refresh();
      if (canSyncRef.current) void sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh, sync]);

  /** After a tap was saved on the phone: shows it, and sends it if there's signal. */
  const saved = useCallback(async () => {
    await refresh();
    if (canSyncRef.current) void sync();
  }, [refresh, sync]);

  /** "Subir ahora", once what failed before was cleared to be tried again. */
  const retry = useCallback(async () => {
    await refresh();
    void sync();
  }, [refresh, sync]);

  return { saved, retry };
}
