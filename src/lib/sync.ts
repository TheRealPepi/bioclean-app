import type { Id } from "../../convex/_generated/dataModel";
import { photoBytes, type StoredPhoto } from "./outbox";

// What the phone's upload queues share (deliveries in OutboxProvider, visits in
// VisitsOutboxProvider): nothing here knows what is being uploaded. When they
// run is in `useUploadQueue`.

/** Shown when a tap couldn't be saved on the phone: nothing happened, they can try again. */
export const STORAGE_ERROR =
  "No se pudo guardar en el teléfono. Revisa que tenga espacio libre e inténtalo de nuevo.";

// A photo is a few hundred KB; on a weak signal give up after a minute and retry later.
const UPLOAD_TIMEOUT_MS = 60_000;
export const RETRY_INTERVAL_MS = 30_000;

/**
 * The photo upload request failed (no signal, timeout). Convex mutations never
 * fail for lack of signal (they wait and retry by themselves), so this is the
 * only error that means "try again later"; any other one is a server rejection.
 */
export class UploadNetworkError extends Error {}

/** Only one tab uploads at a time (locks are missing on old browsers; then it's per tab). */
export async function withSyncLock(fn: () => Promise<void>): Promise<void> {
  if (navigator.locks) await navigator.locks.request("bioclean-sync", fn);
  else await fn();
}

/** Uploads one photo to the URL `getUrl` hands out, and returns its storage id. */
export async function uploadStoredPhoto(
  photo: StoredPhoto,
  getUrl: () => Promise<string>,
): Promise<Id<"_storage">> {
  // Read before the request, so an unreadable photo isn't mistaken for no signal.
  const { bytes, type } = await photoBytes(photo);
  const url = await getUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  const networkError = (e: unknown) => {
    throw new UploadNetworkError(String(e));
  };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": type },
      body: bytes,
      signal: controller.signal,
    }).catch(networkError);
    // A 5xx is a server hiccup worth retrying; a 4xx will fail every time.
    if (response.status >= 500) throw new UploadNetworkError(`Upload failed: ${response.status}`);
    if (!response.ok) throw new Error(`Upload failed: ${response.status}`);
    const { storageId } = (await response.json().catch(networkError)) as {
      storageId: Id<"_storage">;
    };
    return storageId;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Uploads what is waiting, oldest first. An item the server rejected before
 * (`error`) is skipped until the user retries it, unless the queue says
 * otherwise with `skip`. Without signal it stops, and the next trigger starts
 * over; a rejection is kept on the item and the rest still go up.
 */
export async function drainQueue<Item extends { id: string; error?: string }>(queue: {
  list: () => Promise<Item[]>;
  canSync: () => boolean;
  /** Items to leave alone this time. By default, the ones that were rejected. */
  skip?: (item: Item) => boolean;
  upload: (item: Item) => Promise<void>;
  /** Called once an item is up. A queue whose items outlive one upload may keep it. */
  remove: (id: string) => Promise<void>;
  markFailed: (item: Item, error: unknown) => Promise<void>;
  onItem?: (item: Item) => void;
  afterItem?: (item: Item) => Promise<void> | void;
}): Promise<void> {
  const skip = queue.skip ?? ((item: Item) => Boolean(item.error));
  for (const item of await queue.list()) {
    if (!queue.canSync()) break;
    if (skip(item)) continue;
    queue.onItem?.(item);
    try {
      await queue.upload(item);
      await queue.remove(item.id);
    } catch (e) {
      if (e instanceof UploadNetworkError) break; // No signal: try again later.
      await queue.markFailed(item, e);
    } finally {
      await queue.afterItem?.(item);
    }
  }
}
