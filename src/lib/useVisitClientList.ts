import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { cleanName, normalizeKey } from "../../convex/lib/text";
import { readCache, writeCache } from "./offlineCache";

export type VisitClientList = FunctionReturnType<typeof api.clients.listForVisits>;
export type VisitClientListState = {
  /** Live list, or the last one saved on this phone; undefined if never downloaded. */
  clients: VisitClientList | undefined;
  /** When the saved list was last refreshed from the server. */
  syncedAt: number | undefined;
};

/** No `_id`: a prospect typed in a visit that is still on the phone. */
export type VisitClientOption = Omit<VisitClientList[number], "_id"> & { _id?: Id<"clients"> };

/**
 * The list to pick from, plus the prospects typed in visits the server hasn't
 * made clients of yet (`visits`), so they can be picked again without signal.
 * The server matches them by name when the report goes up.
 */
export function withPendingProspects(
  clients: VisitClientList | undefined,
  visits: { clientId?: Id<"clients">; clientName: string }[],
): VisitClientOption[] | undefined {
  if (!clients) return undefined;
  const known = new Set(clients.map((c) => normalizeKey(c.name)));
  const pending: VisitClientOption[] = [];
  for (const visit of visits) {
    const key = normalizeKey(visit.clientName);
    if (visit.clientId || !key || known.has(key)) continue;
    known.add(key);
    pending.push({ name: cleanName(visit.clientName), prospect: true, lastDeliveryAt: null });
  }
  if (pending.length === 0) return clients;
  return [...clients, ...pending].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

const KEY = "visitClients";
const SYNCED_KEY = "visitClientsSyncedAt";

/**
 * The clients and prospects a salesperson can pick, downloaded for as long as
 * the app is open so they're on the phone before the signal is gone. The same
 * as `useClientList` for drivers, who don't see the prospects.
 */
export function useVisitClientList(): VisitClientListState {
  const live = useQuery(api.clients.listForVisits, {});
  const [cached] = useState(() => readCache<VisitClientList>(KEY));
  const [syncedAt, setSyncedAt] = useState(() => readCache<number>(SYNCED_KEY));

  useEffect(() => {
    if (live === undefined) return;
    const now = Date.now();
    writeCache(KEY, live);
    writeCache(SYNCED_KEY, now);
    setSyncedAt(now);
  }, [live]);

  return { clients: live ?? cached, syncedAt };
}
