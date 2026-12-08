import type { CSSProperties } from "react";
import {
  departureUnrecorded,
  VISIT_REJECTIONS,
  VISIT_RESULTS,
  VISIT_STATUSES,
  VISIT_TYPES,
  visitStatus,
  visitTypeFor,
  type VisitProgress,
  type VisitRejection,
  type VisitResult,
  type VisitStatus,
  type VisitType,
} from "../../convex/lib/visits";

export {
  departureUnrecorded,
  VISIT_REJECTIONS,
  VISIT_RESULTS,
  VISIT_STATUSES,
  VISIT_TYPES,
  visitStatus,
  visitTypeFor,
};
export type { VisitProgress, VisitRejection, VisitResult, VisitStatus, VisitType };

type ResultMeta = { label: string; fg: string; bg: string };

/** How a visit ended, colored like the status of a delivery. */
export const VISIT_RESULT_META: Record<VisitResult, ResultMeta> = {
  pedido: { label: "Levantó pedido", fg: "#15803d", bg: "#dcfce7" },
  cotizacion: { label: "Pidió cotización", fg: "#1d4ed8", bg: "#dbeafe" },
  muestra: { label: "Se dejó muestra", fg: "#7e22ce", bg: "#f3e8ff" },
  volver: { label: "Volver a visitar", fg: "#b45309", bg: "#fef3c7" },
  no_interesado: { label: "Sin interés", fg: "#b91c1c", bg: "#fee2e2" },
};

/**
 * How far along a visit is. A visit with its report shows how it ended
 * instead (`VISIT_RESULT_META`); these are for the ones that have none yet,
 * and for filtering.
 */
export const VISIT_STATUS_META: Record<VisitStatus, ResultMeta> = {
  en_visita: { label: "En visita", fg: "#0e7490", bg: "#cffafe" },
  sin_reporte: { label: "Sin reporte", fg: "#b45309", bg: "#fef3c7" },
  completa: { label: "Completa", fg: "#15803d", bg: "#dcfce7" },
  descartada: { label: "Cancelada", fg: "#52525b", bg: "#f4f4f5" },
};

export const VISIT_TYPE_LABEL: Record<VisitType, string> = {
  prospecto: "Prospecto nuevo",
  cliente_actual: "Cliente actual",
  cliente_inactivo: "Cliente inactivo",
};

export const VISIT_REJECTION_LABEL: Record<VisitRejection, string> = {
  precio: "Precio",
  proveedor: "Ya tiene proveedor",
  no_decide: "No decide él",
  otro: "Otro",
};

export function isVisitResult(value: string | null): value is VisitResult {
  return value !== null && value in VISIT_RESULT_META;
}

export function isVisitType(value: string | null): value is VisitType {
  return value !== null && value in VISIT_TYPE_LABEL;
}

export function isVisitStatus(value: string | null): value is VisitStatus {
  return value !== null && value in VISIT_STATUS_META;
}

/** How a visit ended, for one that did: one without its report, or discarded, has no result to show. */
export const visitOutcome = (visit: {
  result?: VisitResult | null;
  discardedAt?: number | null;
}): VisitResult | null => (visit.discardedAt == null ? (visit.result ?? null) : null);

/** How many visits ended each way, and how many there are in all: what the filter chips show. */
export function countVisitResults(
  visits: Iterable<Parameters<typeof visitOutcome>[0]>,
): Record<VisitResult, number> & { all: number } {
  const counts = { pedido: 0, cotizacion: 0, muestra: 0, volver: 0, no_interesado: 0, all: 0 };
  for (const visit of visits) {
    const outcome = visitOutcome(visit);
    if (outcome) counts[outcome]++;
    counts.all++;
  }
  return counts;
}

/** Same CSS custom properties as the status badge, so it can reuse its styles. */
export function visitResultStyle(result: VisitResult): CSSProperties {
  const meta = VISIT_RESULT_META[result];
  return { "--status-fg": meta.fg, "--status-bg": meta.bg } as CSSProperties;
}

export function visitStatusStyle(status: VisitStatus): CSSProperties {
  const meta = VISIT_STATUS_META[status];
  return { "--status-fg": meta.fg, "--status-bg": meta.bg } as CSSProperties;
}

/**
 * How long a visit lasted, or why nobody can say: "33 min", "En visita",
 * "Salida sin registrar"; nothing for a discarded one.
 */
export function visitDurationLabel(visit: VisitProgress, now: number): string {
  if (visit.leftAt != null) return formatDuration(visit.leftAt - visit.arrivedAt);
  if (visit.discardedAt != null) return "";
  return departureUnrecorded(visit, now) ? "Salida sin registrar" : "En visita";
}

// What the salesperson taps instead of typing. Any of them can be edited.

/** The job of who they spoke with. */
export const CONTACT_ROLES = ["Dueño", "Gerente", "Compras", "Encargado"];

/** What usually comes next after each result, the likeliest first. */
export const NEXT_STEPS: Record<Exclude<VisitResult, "no_interesado">, string[]> = {
  pedido: ["Entregar pedido", "Confirmar pedido", "Llamar"],
  cotizacion: ["Enviar cotización", "Llamar", "Volver a visitar"],
  muestra: ["Preguntar por la muestra", "Volver a visitar", "Llamar"],
  volver: ["Volver a visitar", "Llamar", "Enviar información"],
};

/** Days from the visit to the follow-up. */
export const FOLLOW_UP_IN = [
  { days: 1, label: "Mañana" },
  { days: 3, label: "En 3 días" },
  { days: 7, label: "En 1 semana" },
  { days: 14, label: "En 2 semanas" },
  { days: 30, label: "En 1 mes" },
];

/** "18 min", "1 h 05 min"; "menos de 1 min" for a visit saved in seconds. */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "menos de 1 min";
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h ${String(rest).padStart(2, "0")} min`;
}

/** "$1,800" or "$1,800.50": the company's own currency, whichever it is. */
export function formatAmount(amount: number): string {
  const [whole, cents] = amount.toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `$${grouped}${cents === "00" ? "" : `.${cents}`}`;
}

/** The amount as typed ("1,800.50", "$ 1800"), or undefined if it isn't a number. */
export function parseAmount(text: string): number | undefined {
  const clean = text.replace(/[\s$,]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return undefined;
  return Number(clean);
}
