import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import {
  capabilitiesFor,
  displayName,
  getCompany,
  getOwned,
  memberByEmail,
  requireOffice,
  requireUser,
  type Role,
} from "./lib/access";
import { isValidPoint, type Point } from "./lib/geo";
import { routeKind as routeKindValidator } from "./schema";
import {
  MAX_ROUTE_STOPS,
  ROUTE_KEEP_MS,
  ROUTE_TTL_MS,
  routeKind,
  type RouteKind,
} from "./lib/routes";

/**
 * What someone can do at the stops of their routes: a salesperson visits,
 * anyone else delivers, and someone with both roles has routes of either kind.
 */
function routeKindsFor(role: Role): RouteKind[] {
  const can = capabilitiesFor(role);
  if (!can.includes("visit")) return ["deliveries"];
  return can.includes("deliver") ? ["visits", "deliveries"] : ["visits"];
}

/**
 * Whether a stop is done: there is a delivery to that client since the route
 * was created or, on a salesperson's route, a visit that wasn't discarded. By
 * anyone: the stop is the client's, not the person's.
 */
async function stopDone(ctx: QueryCtx, kind: RouteKind, clientId: Id<"clients">, since: number) {
  if (kind === "visits") {
    const visit = await ctx.db
      .query("visits")
      .withIndex("by_client", (q) => q.eq("clientId", clientId).gte("arrivedAt", since))
      .filter((q) => q.eq(q.field("discardedAt"), undefined))
      .first();
    return visit !== null;
  }
  const delivery = await ctx.db
    .query("deliveries")
    .withIndex("by_client", (q) => q.eq("clientId", clientId).gte("deliveredAt", since))
    .first();
  return delivery !== null;
}

/**
 * The route with which of its stops are done (`stopDone`). A route's stops are
 * always clients of its own company (see `routeFields`).
 */
async function withProgress(ctx: QueryCtx, route: Doc<"routes">) {
  const kind = routeKind(route);
  const stops = await Promise.all(
    route.stops.map(async (stop) => ({
      clientId: stop.clientId,
      clientName: stop.clientName,
      location: { lat: stop.location.lat, lng: stop.location.lng },
      customLocation: stop.customLocation ?? false,
      done: await stopDone(ctx, kind, stop.clientId, route._creationTime),
    })),
  );
  return {
    _id: route._id,
    createdAt: route._creationTime,
    expiresAt: route.expiresAt,
    kind,
    // Who the route is for: a driver, or a salesperson when `kind` is "visits".
    driverId: route.driverId,
    driverName: route.driverName,
    base: route.base ? { lat: route.base.lat, lng: route.base.lng } : null,
    returnToBase: route.returnToBase,
    stops,
  };
}

/** Every route still kept, newest first. Expired ones stay until `purgeExpired` deletes them. */
export const listAdmin = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireOffice(ctx);
    const routes = await ctx.db
      .query("routes")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .order("desc")
      .collect();
    return await Promise.all(routes.map((route) => withProgress(ctx, route)));
  },
});

/**
 * The caller's latest routes, of the kinds they work: visits for a
 * salesperson, deliveries for anyone else, both for who does both (a route
 * from before they changed role is not theirs to do). Expired ones are
 * included: a query can't watch the clock, so the phone hides them by
 * `expiresAt` (also without signal).
 */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const { user, role, companyId } = await requireUser(ctx);
    const mine = routeKindsFor(role);
    const routes = await ctx.db
      .query("routes")
      .withIndex("by_company_driver", (q) =>
        q.eq("companyId", companyId).eq("driverId", user._id),
      )
      .order("desc")
      .take(5);
    const result = await Promise.all(
      routes
        .filter((route) => mine.includes(routeKind(route)))
        .map((route) => withProgress(ctx, route)),
    );
    return result.map(({ stops, ...route }) => ({
      ...route,
      // `delivered` is what app versions from before visit routes read.
      stops: stops.map((stop) => ({ ...stop, delivered: stop.done })),
    }));
  },
});

const routeArgs = {
  driverId: v.id("users"),
  // Only counts for someone who both delivers and visits; anyone else's
  // routes are of what their role does.
  kind: v.optional(routeKindValidator),
  // In visit order.
  stops: v.array(
    v.object({
      clientId: v.id("clients"),
      // Only when the office chose a location for this route; otherwise the client's saved one.
      location: v.optional(v.object({ lat: v.number(), lng: v.number() })),
    }),
  ),
  returnToBase: v.boolean(),
};

/** What the office chose in the builder, checked and with each client's name and location. */
async function routeFields(
  ctx: QueryCtx,
  companyId: Id<"companies">,
  args: {
    driverId: Id<"users">;
    kind?: RouteKind;
    stops: { clientId: Id<"clients">; location?: Point }[];
    returnToBase: boolean;
  },
) {
  const { driverId, returnToBase } = args;
  const clientIds = args.stops.map((s) => s.clientId);

  // tenant-ok: only used if this user is a member of the caller's company.
  const driver = await ctx.db.get(driverId);
  const membership = await memberByEmail(ctx, driver?.email);
  if (!driver || membership?.companyId !== companyId) {
    throw new ConvexError("Esa persona ya no tiene acceso a la app. Elige otra.");
  }
  const kinds = routeKindsFor(membership.role);
  // An office tab from before someone could do both doesn't say which: asking
  // beats guessing, which would hand them a route of the other kind.
  const kind = kinds.length === 1 ? kinds[0] : kinds.find((k) => k === args.kind);
  if (!kind) throw new ConvexError("Elige el tipo de ruta. Si no aparece, recarga la página.");
  if (clientIds.length === 0) throw new ConvexError("Elige al menos un cliente.");
  if (clientIds.length > MAX_ROUTE_STOPS) {
    throw new ConvexError(`Una ruta puede tener hasta ${MAX_ROUTE_STOPS} paradas.`);
  }
  if (new Set(clientIds).size !== clientIds.length) {
    throw new ConvexError("Hay un cliente repetido en la ruta.");
  }

  const stops: Doc<"routes">["stops"] = [];
  for (const { clientId, location: custom } of args.stops) {
    const client = await getOwned(ctx, companyId, clientId);
    if (!client) throw new ConvexError("Uno de los clientes ya no existe. Vuelve a elegirlos.");
    if (custom) {
      if (!isValidPoint(custom)) {
        throw new ConvexError(`La ubicación de ${client.name} no es válida.`);
      }
      stops.push({ clientId, clientName: client.name, location: custom, customLocation: true });
    } else if (client.location) {
      stops.push({ clientId, clientName: client.name, location: client.location });
    } else {
      throw new ConvexError(`${client.name} no tiene ubicación. Dale una para esta ruta.`);
    }
  }

  const company = await getCompany(ctx, companyId);
  return {
    companyId,
    driverId,
    driverName: displayName(driver),
    kind,
    stops,
    base: company.base,
    returnToBase,
  };
}

export const create = mutation({
  args: routeArgs,
  handler: async (ctx, args) => {
    const { companyId } = await requireOffice(ctx);
    return await ctx.db.insert("routes", {
      ...(await routeFields(ctx, companyId, args)),
      expiresAt: Date.now() + ROUTE_TTL_MS,
    });
  },
});

/**
 * Changes a route its driver or salesperson still sees. It stays the same
 * route: it expires when it was going to, and the stops already done still
 * count (they're measured from when the route was created). Given to someone
 * of the other role it changes kind, as it does when the office changes the
 * kind for someone who does both, and its stops are then counted from the
 * other records.
 */
export const update = mutation({
  args: { routeId: v.id("routes"), ...routeArgs },
  handler: async (ctx, { routeId, ...args }) => {
    const { companyId } = await requireOffice(ctx);
    const route = await getOwned(ctx, companyId, routeId);
    if (!route) throw new ConvexError("Esa ruta ya no existe.");
    if (route.expiresAt <= Date.now()) {
      throw new ConvexError("Esa ruta ya venció. Crea una nueva con «Usar de nuevo».");
    }
    // `replace`, not `patch`: a base that was removed has to go from the route too.
    await ctx.db.replace(routeId, {
      ...(await routeFields(ctx, companyId, args)),
      expiresAt: route.expiresAt,
    });
    return routeId;
  },
});

export const remove = mutation({
  args: { routeId: v.id("routes") },
  handler: async (ctx, { routeId }) => {
    const { companyId } = await requireOffice(ctx);
    if (await getOwned(ctx, companyId, routeId)) await ctx.db.delete(routeId);
  },
});

/** Daily (see `crons.ts`): deletes every company's routes that expired more than `ROUTE_KEEP_MS` ago. */
export const purgeExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("routes")
      .withIndex("by_expires", (q) => q.lt("expiresAt", Date.now() - ROUTE_KEEP_MS))
      .collect();
    for (const route of old) await ctx.db.delete(route._id);
    return { deleted: old.length };
  },
});
