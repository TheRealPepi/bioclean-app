// Shared by the backend and the frontend: the office's lists show a client's
// status, and a visit keeps the one its client had when it started.

import { DAY_MS } from "./dates";

/** A client that hasn't been delivered to for this long is taken as inactive. */
export const INACTIVE_AFTER_MS = 90 * DAY_MS;

export const CLIENT_STATUSES = ["activo", "inactivo", "prospecto"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

/** What of a client says where it stands; a missing fact can be undefined or null. */
export type ClientStanding = { prospect?: boolean | null; lastDeliveryAt?: number | null };

/**
 * Where a client stands. Nobody sets it: a salesperson's prospect is one until
 * its first order or delivery, and a client is active unless its last delivery
 * was long ago. One that was never delivered to (it just ordered) is active.
 */
export function clientStatus(client: ClientStanding, now: number): ClientStatus {
  if (client.prospect) return "prospecto";
  if (client.lastDeliveryAt != null && now - client.lastDeliveryAt > INACTIVE_AFTER_MS) {
    return "inactivo";
  }
  return "activo";
}
