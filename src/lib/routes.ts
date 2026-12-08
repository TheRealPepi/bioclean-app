import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { ROUTE_KINDS, type RouteKind } from "../../convex/lib/routes";
import { normalizeKey } from "../../convex/lib/text";
import { formatShort } from "./dates";
import { googleMapsRouteUrls, MAPS_STOPS_PER_LINK } from "./maps";

export type AdminRoute = FunctionReturnType<typeof api.routes.listAdmin>[number];
/** A route as its driver or salesperson gets it on the phone. */
export type MyRoute = FunctionReturnType<typeof api.routes.listMine>[number];

/** The words that change with what is done at each stop. */
export const ROUTE_KIND_COPY: Record<
  RouteKind,
  {
    label: string;
    /** Who has a route of this kind. */
    role: string;
    person: string;
    register: string;
    done: string;
    doneCount: (n: number) => string;
  }
> = {
  deliveries: {
    label: "Entregas",
    role: "Chofer",
    person: "el chofer",
    register: "Registrar entrega",
    done: "Entregada",
    doneCount: (n) => (n === 1 ? "entregada" : "entregadas"),
  },
  visits: {
    label: "Visitas",
    role: "Vendedor",
    person: "el vendedor",
    register: "Registrar visita",
    done: "Visitada",
    doneCount: (n) => (n === 1 ? "visitada" : "visitadas"),
  },
};

/** Someone a route can be for. */
type Assignee = { _id: string; name: string };

/**
 * What "Nueva ruta" asks and offers about who the route is for. The type of
 * route is only asked of a company with both drivers and salespeople
 * (`bothKinds`): with one of them, it's theirs. Until the office picks it
 * (`pickedKind`), it is that of whoever the route is already for. `people` is
 * who a route of that kind can be for, and `chosen` whether the assignee is
 * one of them. A salesperson's route is one of visits: the server decides it
 * the same way, from their role. Someone who both delivers and visits is in
 * both lists, and says nothing about the type: it is the one the route being
 * edited already has (`routeKind`), or the office has to pick it.
 */
export function routeAssignment({
  drivers,
  salespeople,
  pickedKind,
  assigneeId,
  routeKind = null,
}: {
  drivers: Assignee[];
  salespeople: Assignee[];
  pickedKind: RouteKind | null;
  assigneeId: string;
  routeKind?: RouteKind | null;
}): { bothKinds: boolean; kind: RouteKind | null; people: Assignee[]; chosen: boolean } {
  const groups: Record<RouteKind, Assignee[]> = { deliveries: drivers, visits: salespeople };
  const has = (kind: RouteKind) => groups[kind].length > 0;
  const kindOf = (id: string) => {
    const kinds = ROUTE_KINDS.filter((kind) => groups[kind].some((p) => p._id === id));
    return kinds.length === 1 ? kinds[0] : (kinds.find((kind) => kind === routeKind) ?? null);
  };
  const bothKinds = ROUTE_KINDS.every(has);
  const kind = bothKinds
    ? (pickedKind ?? kindOf(assigneeId))
    : ((["visits", "deliveries"] as const).find(has) ?? null);
  const people = kind ? groups[kind] : [];
  return { bothKinds, kind, people, chosen: people.some((p) => p._id === assigneeId) };
}

/** Who the route is for right after its type is picked: an only one is chosen already, or else nobody. */
export const onlyAssignee = (people: Assignee[]): string => (people.length === 1 ? people[0]._id : "");

/** A delivery or a visit the phone has and the server may not: who it was to, and when. */
export type RouteWaiting = {
  clientId?: string;
  clientName: string;
  at: number;
  /** A visit they're still on. */
  ongoing?: boolean;
};

export type StopState = "done" | "ongoing" | "queued" | "pending";

/**
 * How far along a stop of the route on the phone is: "done" once the server
 * has its delivery or visit; "queued" while that is still on the phone, or
 * "ongoing" for a visit they're still on; "pending" otherwise. What is on the
 * phone from before the route was made isn't of this route.
 */
export function stopState(
  stop: { clientId: string; clientName: string; done?: boolean; delivered?: boolean },
  routeCreatedAt: number,
  waiting: RouteWaiting[],
): StopState {
  // A route kept on the phone by a version from before visit routes says
  // `delivered` instead of `done`.
  if (stop.done ?? stop.delivered) return "done";
  const key = normalizeKey(stop.clientName);
  const mine = waiting.filter(
    (item) =>
      item.at >= routeCreatedAt &&
      (item.clientId === stop.clientId || normalizeKey(item.clientName) === key),
  );
  if (mine.length === 0) return "pending";
  return mine.some((item) => item.ongoing) ? "ongoing" : "queued";
}

type Point = { lat: number; lng: number };
type RouteShape = {
  base: Point | null;
  returnToBase: boolean;
  stops: { clientName: string; location: Point }[];
};

/** What the builder starts from: "Usar de nuevo", or the route being edited. */
export type RouteTemplate = {
  driverId: AdminRoute["driverId"];
  /** What the route it comes from was of: what says it for someone who both delivers and visits. */
  kind: RouteKind;
  /** In visit order. `location` only when the office set one for the route. */
  stops: { clientId: AdminRoute["stops"][number]["clientId"]; location?: Point }[];
  returnToBase: boolean;
};

export const routeTemplate = (route: AdminRoute): RouteTemplate => ({
  driverId: route.driverId,
  kind: route.kind,
  stops: route.stops.map((s) => ({
    clientId: s.clientId,
    ...(s.customLocation ? { location: s.location } : {}),
  })),
  returnToBase: route.returnToBase,
});

export const stopsLabel = (n: number) => (n === 1 ? "1 parada" : `${n} paradas`);

/** Google Maps links for the whole route (several when it has many stops). */
export function routeMapsUrls(route: RouteShape): string[] {
  return googleMapsRouteUrls(
    route.stops.map((s) => s.location),
    route.returnToBase ? route.base : null,
  );
}

/** "Paradas 1 a 10", for a route split in several links. */
export function legLabel(index: number, route: RouteShape): string {
  const first = index * MAPS_STOPS_PER_LINK + 1;
  if (first > route.stops.length) return "Regreso a la base";
  const last = Math.min(first + MAPS_STOPS_PER_LINK - 1, route.stops.length);
  return first === last ? `Parada ${first}` : `Paradas ${first} a ${last}`;
}

/** The text the office sends the driver or the salesperson by WhatsApp. */
export function routeMessage(
  route: RouteShape & { kind: RouteKind; driverName: string; expiresAt: number },
  appUrl: string,
): string {
  const urls = routeMapsUrls(route);
  const lines = [
    `Ruta de ${ROUTE_KIND_COPY[route.kind].label.toLowerCase()} · ${route.driverName.split(" ")[0]}`,
    `${stopsLabel(route.stops.length)}${route.returnToBase && route.base ? " y regreso a la base" : ""}`,
    "",
    ...route.stops.map((stop, i) => `${i + 1}. ${stop.clientName}`),
    "",
  ];
  if (urls.length === 1) {
    lines.push("Abrir en Google Maps:", urls[0]);
  } else {
    lines.push("Abrir en Google Maps (un enlace por tramo):");
    urls.forEach((url, i) => lines.push(`${legLabel(i, route)}: ${url}`));
  }
  lines.push(
    "",
    `También la tienes en la app, en "Tu ruta", hasta el ${formatShort(route.expiresAt)}:`,
    appUrl,
  );
  return lines.join("\n");
}
