// Shared by the backend and the frontend (route builder).

const HOUR_MS = 60 * 60 * 1000;

/**
 * What is done at each stop, which follows from who the route is for: a
 * salesperson visits, anyone else delivers. For someone who does both, the
 * office says which when it makes the route.
 */
export const ROUTE_KINDS = ["deliveries", "visits"] as const;
export type RouteKind = (typeof ROUTE_KINDS)[number];

/** Routes from before salespeople had them carry no kind: they are delivery routes. */
export const routeKind = (route: { kind?: RouteKind }): RouteKind => route.kind ?? "deliveries";

/** How long its driver or salesperson sees a route, counted from when the office created it. */
export const ROUTE_TTL_MS = 24 * HOUR_MS;

/** How long an expired route stays in the office's list before it's deleted. */
export const ROUTE_KEEP_MS = 30 * 24 * HOUR_MS;

export const MAX_ROUTE_STOPS = 25;
