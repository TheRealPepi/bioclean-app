import { useQuery } from "convex/react";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import { byName, cleanName, normalizeKey } from "../../convex/lib/text";
import { readCache, writeCache } from "./offlineCache";

/** A list of clients kept on the phone. */
export type CachedClients<List> = {
  /** Live list, or the last one saved on this phone; undefined if never downloaded. */
  clients: List | undefined;
  /** When the saved list was last refreshed from the server. */
  syncedAt: number | undefined;
};

/**
 * Subscribes to a list of clients for as long as the app is open, so it's
 * downloaded to the phone as soon as there's signal (not only when a wizard
 * happens to be opened) and is available later without signal. With "skip",
 * for someone who doesn't use that list, there is none.
 */
export function useCachedClients<Query extends FunctionReference<"query">>(
  query: Query,
  args: Query["_args"] | "skip",
  cacheKey: string,
): CachedClients<FunctionReturnType<Query>> {
  const syncedKey = `${cacheKey}SyncedAt`;
  const skip = args === "skip";
  const live = useQuery(query, args);
  const [cached] = useState(() =>
    skip ? undefined : readCache<FunctionReturnType<Query>>(cacheKey),
  );
  const [syncedAt, setSyncedAt] = useState(() =>
    skip ? undefined : readCache<number>(syncedKey),
  );

  useEffect(() => {
    if (live === undefined) return;
    const now = Date.now();
    writeCache(cacheKey, live);
    writeCache(syncedKey, now);
    setSyncedAt(now);
  }, [live, cacheKey, syncedKey]);

  return { clients: live ?? cached, syncedAt };
}

export type ClientList = FunctionReturnType<typeof api.clients.list>;
export type ClientListState = CachedClients<ClientList>;

/** The clients a driver can deliver to; none for who doesn't deliver (`enabled`). */
export const useClientList = (enabled = true): ClientListState =>
  useCachedClients(api.clients.list, enabled ? {} : "skip", "clients");

/**
 * The list to pick from, plus the new names typed in what is still waiting to
 * upload (`waiting`), so they can be picked again without signal: each one
 * once, as `asOption` makes it. The server matches them by name on upload.
 */
export function withPendingNames<Known extends { name: string }, Typed extends { name: string }>(
  clients: Known[] | undefined,
  waiting: { clientId?: unknown; clientName: string }[],
  asOption: (name: string) => Typed,
): (Known | Typed)[] | undefined {
  if (!clients) return undefined;
  const known = new Set(clients.map((c) => normalizeKey(c.name)));
  const pending: Typed[] = [];
  for (const item of waiting) {
    const key = normalizeKey(item.clientName);
    if (item.clientId || !key || known.has(key)) continue;
    known.add(key);
    pending.push(asOption(cleanName(item.clientName)));
  }
  if (pending.length === 0) return clients;
  return [...clients, ...pending].sort(byName);
}
