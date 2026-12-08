// What the office's tables show of a delivery and of a visit. Shared by the
// lists (`deliveries.list`, `visits.list`) and by a client's page
// (`clients.get`), so a row looks the same wherever it is listed.
import type { Doc } from "../_generated/dataModel";

/** Rows from before offline mode may not have `deliveredAt`. */
export const deliveredAt = (d: Doc<"deliveries">) => d.deliveredAt ?? d._creationTime;

/** "posible_duplicado" wins: it's the one the office has to look at. */
export function deliveryRepeat(d: Doc<"deliveries">) {
  const repeats = (d.invoices ?? []).map((i) => i.repeat);
  if (repeats.includes("posible_duplicado")) return "posible_duplicado" as const;
  if (repeats.includes("seguimiento")) return "seguimiento" as const;
  return null;
}

/** A delivery in the office's tables. */
export const deliveryRow = (d: Doc<"deliveries">) => ({
  _id: d._id,
  deliveredAt: deliveredAt(d),
  clientId: d.clientId,
  clientName: d.clientName,
  invoiceNumber: d.invoiceNumber,
  repeat: deliveryRepeat(d),
  driverId: d.driverId,
  driverName: d.driverName,
  status: d.status,
  notes: d.notes,
  location: d.location,
  locationSource: d.locationSource ?? null,
  vehicleName: d.vehicleName ?? null,
  payment: d.payment ?? null,
  // false only on deliveries from before signatures.
  signed: d.signature !== undefined,
});

/**
 * What every list shows of a visit; `visitStatus` tells from it how far along
 * it is. Salespeople keep it on their phones (`visits.listMine`): it has
 * nothing that is only the office's.
 */
export const visitSummary = (visit: Doc<"visits">) => ({
  _id: visit._id,
  arrivedAt: visit.arrivedAt,
  leftAt: visit.leftAt ?? null,
  departureMissed: visit.departureMissed ?? false,
  discardedAt: visit.discardedAt ?? null,
  reportedAt: visit.reportedAt ?? null,
  // Said on arriving, and settled by the report.
  clientName: visit.clientName ?? null,
  type: visit.type ?? null,
  // Of the report: null until it is saved.
  result: visit.result ?? null,
  orderAmount: visit.orderAmount ?? null,
  followUpOn: visit.followUpOn ?? null,
});

/** A visit in the office's tables. */
export const visitRow = (visit: Doc<"visits">) => ({
  ...visitSummary(visit),
  clientId: visit.clientId ?? null,
  salespersonId: visit.salespersonId,
  salespersonName: visit.salespersonName,
  contactName: visit.contact?.name ?? null,
  rejectionReason: visit.rejectionReason ?? null,
  nextStep: visit.nextStep ?? null,
});
