/**
 * The office's list of deliveries or of visits, opened on these filters.
 * The filters are named as the lists read them from the URL (DeliveriesPage,
 * VisitsPage); the days are "YYYY-MM-DD".
 */
export function listLink(
  list: "entregas" | "visitas",
  filters: { cliente?: string; chofer?: string; vendedor?: string; desde: string; hasta: string },
): string {
  return `/${list}?${new URLSearchParams(filters)}`;
}
