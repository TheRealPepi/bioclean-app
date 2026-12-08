import type { CSSProperties } from "react";
import { DAY_MS } from "../../convex/lib/dates";

/** A client that hasn't been delivered to for this long is taken as inactive. */
export const INACTIVE_AFTER_MS = 90 * DAY_MS;

export const CLIENT_STATUSES = ["activo", "inactivo", "prospecto"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

/**
 * Where a client stands. Nobody sets it: a salesperson's prospect is one until
 * its first order or delivery, and a client is active unless its last delivery
 * was long ago. One that was never delivered to (it just ordered) is active.
 */
export function clientStatus(
  client: { prospect: boolean; lastDeliveryAt: number | null },
  now: number,
): ClientStatus {
  if (client.prospect) return "prospecto";
  if (client.lastDeliveryAt !== null && now - client.lastDeliveryAt > INACTIVE_AFTER_MS) {
    return "inactivo";
  }
  return "activo";
}

/** How many clients there are of each status, and in all: what the filter chips show. */
export function countClientStatuses(
  statuses: Iterable<ClientStatus>,
): Record<ClientStatus, number> & { all: number } {
  const counts = { activo: 0, inactivo: 0, prospecto: 0, all: 0 };
  for (const status of statuses) {
    counts[status]++;
    counts.all++;
  }
  return counts;
}

/** `label` is for one client, `chip` for the filter that lists them. */
export const CLIENT_STATUS_META: Record<
  ClientStatus,
  { label: string; chip: string; help: string; fg: string; bg: string }
> = {
  activo: {
    label: "Activo",
    chip: "Activos",
    help: "Con una entrega en los últimos 90 días, o con un pedido por entregar.",
    fg: "#15803d",
    bg: "#dcfce7",
  },
  inactivo: {
    label: "Inactivo",
    chip: "Inactivos",
    help: "Sin entregas desde hace más de 90 días.",
    fg: "#b45309",
    bg: "#fef3c7",
  },
  prospecto: {
    label: "Prospecto",
    chip: "Prospectos",
    help: "Lo agregó un vendedor en una visita. Los choferes no lo ven hasta su primer pedido o entrega.",
    fg: "#1d4ed8",
    bg: "#dbeafe",
  },
};

export function isClientStatus(value: string | null): value is ClientStatus {
  return value !== null && value in CLIENT_STATUS_META;
}

/** Same CSS custom properties as the status badge, so it can reuse its styles. */
export function clientStatusStyle(status: ClientStatus): CSSProperties {
  const meta = CLIENT_STATUS_META[status];
  return { "--status-fg": meta.fg, "--status-bg": meta.bg } as CSSProperties;
}
