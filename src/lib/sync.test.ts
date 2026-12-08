import { afterEach, expect, test, vi } from "vitest";
import { PhotoReadError } from "./outbox";
import { drainQueue, UploadNetworkError, uploadStoredPhoto, withSyncLock } from "./sync";

type Item = { id: string; error?: string };

/** A queue in memory, recording what `drainQueue` did with it. */
function queue(items: Item[], upload: (item: Item) => Promise<void> = async () => {}) {
  const log: string[] = [];
  let online = true;
  return {
    log,
    items,
    setOnline: (value: boolean) => (online = value),
    run: () =>
      drainQueue<Item>({
        list: async () => [...items],
        canSync: () => online,
        upload: async (item) => {
          log.push(`upload ${item.id}`);
          await upload(item);
        },
        remove: async (id) => {
          log.push(`remove ${id}`);
          items.splice(items.findIndex((i) => i.id === id), 1);
        },
        markFailed: async (item, e) => {
          log.push(`failed ${item.id}: ${e instanceof Error ? e.message : String(e)}`);
          item.error = "x";
        },
        onItem: (item) => log.push(`start ${item.id}`),
        afterItem: (item) => {
          log.push(`end ${item.id}`);
        },
      }),
  };
}

test("uploads in order and removes each one once it is up", async () => {
  const q = queue([{ id: "a" }, { id: "b" }]);
  await q.run();
  expect(q.log).toEqual([
    "start a", "upload a", "remove a", "end a",
    "start b", "upload b", "remove b", "end b",
  ]);
  expect(q.items).toEqual([]);
});

test("without signal it stops and keeps everything for later", async () => {
  const q = queue([{ id: "a" }, { id: "b" }], async () => {
    throw new UploadNetworkError("offline");
  });
  await q.run();
  expect(q.log).toEqual(["start a", "upload a", "end a"]);
  expect(q.items).toEqual([{ id: "a" }, { id: "b" }]);
});

test("a rejected item is marked and the next ones still go up", async () => {
  const q = queue([{ id: "a" }, { id: "b" }], async (item) => {
    if (item.id === "a") throw new Error("La visita no es válida.");
  });
  await q.run();
  expect(q.log).toEqual([
    "start a", "upload a", "failed a: La visita no es válida.", "end a",
    "start b", "upload b", "remove b", "end b",
  ]);
  expect(q.items).toEqual([{ id: "a", error: "x" }]);
});

test("an item that failed before waits for a retry", async () => {
  const q = queue([{ id: "a", error: "antes" }, { id: "b" }]);
  await q.run();
  expect(q.log).toEqual(["start b", "upload b", "remove b", "end b"]);
});

test("a queue can say itself what to leave alone", async () => {
  const log: string[] = [];
  const items: Item[] = [{ id: "a", error: "antes" }, { id: "b" }, { id: "c" }];
  await drainQueue<Item>({
    list: async () => items,
    canSync: () => true,
    // A rejected item that still has something to send goes up; one with nothing to do doesn't.
    skip: (item) => item.id === "b",
    upload: async (item) => void log.push(`upload ${item.id}`),
    remove: async (id) => void log.push(`remove ${id}`),
    markFailed: async () => {},
  });
  expect(log).toEqual(["upload a", "remove a", "upload c", "remove c"]);
});

test("stops as soon as the connection drops", async () => {
  const q = queue([{ id: "a" }, { id: "b" }], async () => {
    q.setOnline(false);
  });
  await q.run();
  expect(q.log).toEqual(["start a", "upload a", "remove a", "end a"]);
  expect(q.items).toEqual([{ id: "b" }]);
});

// ------------------------------------------------------------ uploadStoredPhoto

const photo = { bytes: new Uint8Array([1, 2, 3]).buffer, type: "image/jpeg" };
const getUrl = async () => "https://upload.example/x";

afterEach(() => vi.unstubAllGlobals());

test("uploads the bytes and returns the storage id", async () => {
  const fetchMock = vi.fn(async () => Response.json({ storageId: "kg123" }));
  vi.stubGlobal("fetch", fetchMock);
  expect(await uploadStoredPhoto(photo, getUrl)).toBe("kg123");
  const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://upload.example/x");
  expect(init.method).toBe("POST");
  expect(init.headers).toEqual({ "Content-Type": "image/jpeg" });
  expect(init.body).toBe(photo.bytes);
});

test("a failed request or a server hiccup means try again later", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Load failed"))));
  await expect(uploadStoredPhoto(photo, getUrl)).rejects.toBeInstanceOf(UploadNetworkError);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
  await expect(uploadStoredPhoto(photo, getUrl)).rejects.toBeInstanceOf(UploadNetworkError);
});

test("a refusal is not retried as if there were no signal", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 400 })));
  const error = await uploadStoredPhoto(photo, getUrl).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(UploadNetworkError);
});

test("an unreadable photo is reported as such, before asking for a URL", async () => {
  const broken = new Blob(["x"]);
  broken.arrayBuffer = () => Promise.reject(new Error("gone"));
  const url = vi.fn(getUrl);
  await expect(uploadStoredPhoto(broken, url)).rejects.toBeInstanceOf(PhotoReadError);
  expect(url).not.toHaveBeenCalled();
});

test("only one tab uploads at a time, where the browser can tell them apart", async () => {
  const ran: string[] = [];
  const request = vi.fn(async (_name: string, fn: () => Promise<void>) => fn());
  vi.stubGlobal("navigator", { locks: { request } });
  await withSyncLock(async () => void ran.push("locked"));
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][0]).toBe("bioclean-sync");

  // An old browser has no locks: it uploads anyway, one queue per tab.
  vi.stubGlobal("navigator", {});
  await withSyncLock(async () => void ran.push("unlocked"));
  expect(ran).toEqual(["locked", "unlocked"]);

  // What the upload throws reaches whoever asked for it.
  await expect(withSyncLock(() => Promise.reject(new Error("storage")))).rejects.toThrow("storage");
});
