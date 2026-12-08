import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { useCachedClients, withPendingNames, type CachedClients } from "./useClientList";

export type VisitClientList = FunctionReturnType<typeof api.clients.listForVisits>;
export type VisitClientListState = CachedClients<VisitClientList>;

/** No `_id`: a prospect typed in a visit that is still on the phone. */
export type VisitClientOption = Omit<VisitClientList[number], "_id"> & { _id?: Id<"clients"> };

/**
 * The list to pick from, plus the prospects typed in visits the server hasn't
 * made clients of yet (`visits`), so they can be picked again without signal.
 */
export const withPendingProspects = (
  clients: VisitClientList | undefined,
  visits: { clientId?: Id<"clients">; clientName: string }[],
): VisitClientOption[] | undefined =>
  withPendingNames(clients, visits, (name) => ({ name, prospect: true, lastDeliveryAt: null }));

/**
 * The clients and prospects a salesperson can pick. The same as `useClientList`
 * for drivers, who don't see the prospects. None for who doesn't visit (`enabled`).
 */
export const useVisitClientList = (enabled = true): VisitClientListState =>
  useCachedClients(api.clients.listForVisits, enabled ? {} : "skip", "visitClients");
