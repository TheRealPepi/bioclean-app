import type { CSSProperties } from "react";
import {
  CLIENT_STATUSES,
  clientStatus,
  INACTIVE_AFTER_MS,
  type ClientStanding,
  type ClientStatus,
} from "../../convex/lib/clientStatus";

// The rule itself is the server's too (convex/lib/clientStatus); here is how it is shown.
export { CLIENT_STATUSES, clientStatus, INACTIVE_AFTER_MS };
export type { ClientStatus };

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

/**
 * A list of clients narrowed the way Clientes and Nueva ruta do it. The chips
 * count the clients the search finds (`matches`), of every status, so each
 * says how many a tap on it would show; the rows are those of the `selected`
 * status, or all of them. Each row comes with its status as of `now`.
 */
export function filterClients<C extends ClientStanding>(
  clients: readonly C[],
  { now, matches, selected }: { now: number; matches: (client: C) => boolean; selected: ClientStatus | null },
) {
  const found = clients.filter(matches).map((c) => ({ ...c, status: clientStatus(c, now) }));
  return {
    counts: countClientStatuses(found.map((c) => c.status)),
    rows: selected ? found.filter((c) => c.status === selected) : found,
  };
}

/** `label` is for one client, `chip` for the filter that lists them. */
export const CLIENT_STATUS_META: Record<
  ClientStatus,
  { label: string; chip: string; help: string; fg: string; bg: string }
> = {
  activo: {
    label: "Activo",
    chip: "Activos",
    help: "Con una entrega en los últimos 90 días, o cliente al que aún no se le entrega.",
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

/** The chips of a filter by status (`CountChips`), each with how many clients `counts` says it has. */
export function clientStatusChips(counts: Record<ClientStatus, number>) {
  return CLIENT_STATUSES.map((status) => ({
    key: status,
    label: CLIENT_STATUS_META[status].chip,
    count: counts[status],
    style: clientStatusStyle(status),
    title: CLIENT_STATUS_META[status].help,
  }));
}
