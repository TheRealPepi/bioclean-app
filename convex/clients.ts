import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { getCompany, getOwned, requireDelivery, requireOffice, requireVisits } from "./lib/access";
import { isValidPoint } from "./lib/geo";
import { deliveredAt, deliveryRow, visitRow } from "./lib/rows";
import { cleanEmail, cleanName, cleanPhone, isEmail, isPhone, normalizeKey } from "./lib/text";
import { cleanText, MAX_CONTACT_NAME } from "./lib/visits";
import { notifyChannel } from "./schema";

export const MAX_CLIENT_ADDRESS = 200;
export const MAX_CLIENT_NOTES = 1000;

/** How many of a client's latest deliveries and visits its page lists. */
const RECENT = 10;

const companyClients = (ctx: QueryCtx, companyId: Id<"companies">) =>
  ctx.db
    .query("clients")
    .withIndex("by_company_normalized", (q) => q.eq("companyId", companyId))
    .collect();

/** The clients a delivery can be for: a salesperson's prospects aren't among them yet. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireDelivery(ctx);
    const clients = await companyClients(ctx, companyId);
    return clients
      .filter((c) => !c.prospect)
      .map((c) => ({
        _id: c._id,
        name: c.name,
        deliveryCount: c.deliveryCount,
        lastDeliveryAt: c.lastDeliveryAt ?? null,
        location: c.location ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
  },
});

/** A client as the office sees it: with the payment reminder settings and its contact data. */
const adminRow = (c: Doc<"clients">) => ({
  _id: c._id,
  name: c.name,
  deliveryCount: c.deliveryCount,
  lastDeliveryAt: c.lastDeliveryAt ?? null,
  location: c.location ?? null,
  email: c.email ?? null,
  whatsapp: c.whatsapp ?? null,
  creditDays: c.creditDays ?? null,
  notifyBy: c.notifyBy ?? null,
  prospect: c.prospect === true,
  contactName: c.contactName ?? null,
  phone: c.phone ?? null,
  address: c.address ?? null,
  notes: c.notes ?? null,
});

/**
 * The office's client list, with the payment reminder settings. Kept apart from
 * `list` because drivers store that one on their phones.
 */
export const listAdmin = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireOffice(ctx);
    const clients = await companyClients(ctx, companyId);
    return clients.map(adminRow).sort((a, b) => a.name.localeCompare(b.name, "es"));
  },
});

/** A client's visits, newest first, without the ones the salesperson cancelled. */
async function visitsOf(ctx: QueryCtx, clientId: Id<"clients">) {
  const visits = await ctx.db
    .query("visits")
    .withIndex("by_client", (q) => q.eq("clientId", clientId))
    .order("desc")
    .collect();
  return visits.filter((visit) => visit.discardedAt === undefined);
}

/**
 * When each client was last visited, for the office's list; a client that was
 * never visited isn't in it. Apart from `listAdmin`, which the route builder
 * and the filters read too: this one reads every client's visits, and runs
 * again whenever a visit changes.
 */
export const lastVisits = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireOffice(ctx);
    const clients = await companyClients(ctx, companyId);
    const last = await Promise.all(
      clients.map(async (client) => {
        const [visit] = await visitsOf(ctx, client._id);
        return visit ? { clientId: client._id, lastVisitAt: visit.arrivedAt } : null;
      }),
    );
    return last.filter((row) => row !== null);
  },
});

/**
 * One client for its page: its data, its latest deliveries and visits, who the
 * salespeople spoke with there and what they left pending. Null for an id that
 * isn't a client of the company (it comes from a URL).
 */
export const get = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { companyId } = await requireOffice(ctx);
    const client = await getOwned(ctx, companyId, ctx.db.normalizeId("clients", args.id));
    if (!client) return null;

    const deliveries = await ctx.db
      .query("deliveries")
      .withIndex("by_client", (q) => q.eq("clientId", client._id))
      .order("desc")
      .take(RECENT);
    const firstDelivery = await ctx.db
      .query("deliveries")
      .withIndex("by_client", (q) => q.eq("clientId", client._id))
      .first();

    const visits = await visitsOf(ctx, client._id);
    const reported = visits.filter((visit) => visit.reportedAt !== undefined);

    // One entry per person, as of the last time a salesperson spoke with them.
    const contacts = new Map<
      string,
      { name: string; role: string; whatsapp: string | null; lastSeenAt: number; visitId: Id<"visits"> }
    >();
    for (const visit of reported) {
      if (!visit.contact) continue;
      const key = visit.contact.whatsapp || normalizeKey(visit.contact.name);
      if (contacts.has(key)) continue;
      contacts.set(key, {
        name: visit.contact.name,
        role: visit.contact.role,
        whatsapp: visit.contact.whatsapp ?? null,
        lastSeenAt: visit.arrivedAt,
        visitId: visit._id,
      });
    }

    // What the latest report left pending; a later one replaces it, or ends it.
    const latest = reported[0];
    return {
      client: adminRow(client),
      firstDeliveryAt: firstDelivery ? deliveredAt(firstDelivery) : null,
      deliveries: deliveries.map(deliveryRow),
      visitCount: visits.length,
      lastVisitAt: visits[0]?.arrivedAt ?? null,
      firstVisitAt: visits.at(-1)?.arrivedAt ?? null,
      visits: visits.slice(0, RECENT).map(visitRow),
      contacts: [...contacts.values()],
      nextFollowUp: latest?.followUpOn
        ? {
            visitId: latest._id,
            followUpOn: latest.followUpOn,
            nextStep: latest.nextStep ?? null,
            salespersonName: latest.salespersonName,
          }
        : null,
    };
  },
});

/**
 * Who a salesperson can visit: clients and prospects alike. Salespeople store
 * it on their phones, so it has nothing about payments.
 */
export const listForVisits = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireVisits(ctx, "visit");
    const clients = await companyClients(ctx, companyId);
    return clients
      .map((c) => ({
        _id: c._id,
        name: c.name,
        prospect: c.prospect === true,
        lastDeliveryAt: c.lastDeliveryAt ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "es"));
  },
});

/**
 * Returns the company's client matching `name` (ignoring accents/punctuation),
 * creating it if needed: as a prospect when a salesperson is the one adding it.
 */
export async function findOrCreateClient(
  ctx: MutationCtx,
  companyId: Id<"companies">,
  name: string,
  { prospect = false }: { prospect?: boolean } = {},
) {
  const clean = cleanName(name);
  const key = normalizeKey(clean);
  if (!key) throw new ConvexError("Escribe el nombre del cliente.");
  const existing = await ctx.db
    .query("clients")
    .withIndex("by_company_normalized", (q) =>
      q.eq("companyId", companyId).eq("normalizedName", key),
    )
    .first();
  if (existing) return existing;
  const id = await ctx.db.insert("clients", {
    companyId,
    name: clean,
    normalizedName: key,
    deliveryCount: 0,
    ...(prospect ? { prospect: true } : {}),
  });
  return (await getOwned(ctx, companyId, id))!;
}

/**
 * Points every delivery and visit of `fromId` at `toId`, under `toName`.
 * `fromId` is a client already known to be the caller's company's.
 */
async function setClientOfRecords(
  ctx: MutationCtx,
  fromId: Id<"clients">,
  toId: Id<"clients">,
  toName: string,
) {
  const deliveries = await ctx.db
    .query("deliveries")
    .withIndex("by_client", (q) => q.eq("clientId", fromId))
    .collect();
  for (const d of deliveries) {
    await ctx.db.patch(d._id, { clientId: toId, clientName: toName });
  }
  const visits = await ctx.db
    .query("visits")
    .withIndex("by_client", (q) => q.eq("clientId", fromId))
    .collect();
  for (const visit of visits) {
    await ctx.db.patch(visit._id, { clientId: toId, clientName: toName });
  }
}

export const rename = mutation({
  args: { clientId: v.id("clients"), name: v.string() },
  handler: async (ctx, { clientId, name }) => {
    const { companyId } = await requireOffice(ctx);
    const client = await getOwned(ctx, companyId, clientId);
    if (!client) throw new ConvexError("El cliente ya no existe.");

    const clean = cleanName(name);
    const key = normalizeKey(clean);
    if (!key) throw new ConvexError("El nombre no puede estar vacío.");

    const clash = await ctx.db
      .query("clients")
      .withIndex("by_company_normalized", (q) =>
        q.eq("companyId", companyId).eq("normalizedName", key),
      )
      .first();
    if (clash && clash._id !== clientId) {
      throw new ConvexError(
        `Ya existe el cliente "${clash.name}". Usa "Fusionar" para unirlos.`,
      );
    }

    await ctx.db.patch(clientId, { name: clean, normalizedName: key });
    await setClientOfRecords(ctx, clientId, clientId, clean);
  },
});

/** Contact data, credit days and channel for the payment reminders. */
export const updateBilling = mutation({
  args: {
    clientId: v.id("clients"),
    email: v.string(),
    whatsapp: v.string(),
    creditDays: v.union(v.number(), v.null()),
    notifyBy: v.union(notifyChannel, v.null()),
  },
  handler: async (ctx, args) => {
    const { companyId } = await requireOffice(ctx);
    const client = await getOwned(ctx, companyId, args.clientId);
    if (!client) throw new ConvexError("El cliente ya no existe.");
    const { phoneCountryCode } = await getCompany(ctx, companyId);

    const email = cleanEmail(args.email);
    if (email && !isEmail(email)) throw new ConvexError("El correo no es válido.");

    const whatsapp = cleanPhone(args.whatsapp, phoneCountryCode);
    if (whatsapp && !isPhone(whatsapp)) {
      throw new ConvexError(
        `El número de WhatsApp no es válido. Escríbelo con clave de país, por ejemplo +${phoneCountryCode} 987 123 4567.`,
      );
    }

    const { creditDays, notifyBy } = args;
    if (creditDays !== null && (!Number.isInteger(creditDays) || creditDays < 1 || creditDays > 365)) {
      throw new ConvexError("Los días de crédito deben ser un número entre 1 y 365.");
    }

    if (notifyBy !== null) {
      if (notifyBy !== "whatsapp" && !email) {
        throw new ConvexError("Escribe el correo del cliente para avisarle por correo.");
      }
      if (notifyBy !== "email" && !whatsapp) {
        throw new ConvexError("Escribe el WhatsApp del cliente para avisarle por WhatsApp.");
      }
      if (creditDays === null) {
        throw new ConvexError("Escribe los días de crédito para saber cuándo vence cada entrega.");
      }
    }

    await ctx.db.patch(args.clientId, {
      email: email || undefined,
      whatsapp: whatsapp || undefined,
      creditDays: creditDays ?? undefined,
      notifyBy: notifyBy ?? undefined,
    });
  },
});

/**
 * Who to ask for at the client and how to reach them, its address as written
 * and the office's notes. An empty field is cleared.
 */
export const updateDetails = mutation({
  args: {
    clientId: v.id("clients"),
    contactName: v.string(),
    phone: v.string(),
    address: v.string(),
    notes: v.string(),
  },
  handler: async (ctx, args) => {
    const { companyId } = await requireOffice(ctx);
    const client = await getOwned(ctx, companyId, args.clientId);
    if (!client) throw new ConvexError("El cliente ya no existe.");
    const { phoneCountryCode } = await getCompany(ctx, companyId);

    const contactName = cleanText(args.contactName);
    if (contactName.length > MAX_CONTACT_NAME) {
      throw new ConvexError("El nombre del contacto es demasiado largo.");
    }

    const phone = cleanPhone(args.phone, phoneCountryCode);
    if (phone && !isPhone(phone)) {
      throw new ConvexError(
        `El teléfono no es válido. Escríbelo con 10 dígitos, o con clave de país: +${phoneCountryCode} 987 123 4567.`,
      );
    }

    const address = cleanText(args.address);
    if (address.length > MAX_CLIENT_ADDRESS) {
      throw new ConvexError("La dirección es demasiado larga.");
    }

    // Notes keep their line breaks.
    const notes = args.notes.trim();
    if (notes.length > MAX_CLIENT_NOTES) {
      throw new ConvexError(`Las notas son demasiado largas (máximo ${MAX_CLIENT_NOTES} caracteres).`);
    }

    await ctx.db.patch(args.clientId, {
      contactName: contactName || undefined,
      phone: phone || undefined,
      address: address || undefined,
      notes: notes || undefined,
    });
  },
});

/**
 * The office says a salesperson's prospect is a client already (drivers then
 * find it to deliver to it), or that a client nobody delivered to is still
 * only a prospect. Orders and deliveries keep making clients on their own.
 */
export const setProspect = mutation({
  args: { clientId: v.id("clients"), prospect: v.boolean() },
  handler: async (ctx, { clientId, prospect }) => {
    const { companyId } = await requireOffice(ctx);
    const client = await getOwned(ctx, companyId, clientId);
    if (!client) throw new ConvexError("El cliente ya no existe.");
    if (prospect && client.deliveryCount > 0) {
      throw new ConvexError("Un cliente con entregas no puede volver a ser prospecto.");
    }
    await ctx.db.patch(clientId, { prospect: prospect ? true : undefined });
  },
});

/** Moves every delivery and visit of `fromId` to `intoId` and deletes `fromId`. */
export const merge = mutation({
  args: { fromId: v.id("clients"), intoId: v.id("clients") },
  handler: async (ctx, { fromId, intoId }) => {
    const { companyId } = await requireOffice(ctx);
    if (fromId === intoId) throw new ConvexError("Elige un cliente distinto.");
    const from = await getOwned(ctx, companyId, fromId);
    const into = await getOwned(ctx, companyId, intoId);
    if (!from || !into) throw new ConvexError("El cliente ya no existe.");

    await setClientOfRecords(ctx, fromId, intoId, into.name);
    await ctx.db.patch(intoId, {
      deliveryCount: into.deliveryCount + from.deliveryCount,
      lastDeliveryAt: Math.max(into.lastDeliveryAt ?? 0, from.lastDeliveryAt ?? 0) || undefined,
      location: into.location ?? from.location,
      email: into.email ?? from.email,
      whatsapp: into.whatsapp ?? from.whatsapp,
      creditDays: into.creditDays ?? from.creditDays,
      notifyBy: into.notifyBy ?? from.notifyBy,
      contactName: into.contactName ?? from.contactName,
      phone: into.phone ?? from.phone,
      address: into.address ?? from.address,
      notes: into.notes ?? from.notes,
      // A client as soon as one of the two is.
      prospect: into.prospect && from.prospect ? true : undefined,
    });
    const reminders = await ctx.db
      .query("reminders")
      .withIndex("by_client", (q) => q.eq("clientId", fromId))
      .collect();
    for (const reminder of reminders) {
      await ctx.db.patch(reminder._id, { clientId: intoId });
    }
    // Routes keep the stop where it was, now for the surviving client (or drop
    // it if that client was already a stop).
    const routes = await ctx.db
      .query("routes")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();
    for (const route of routes) {
      if (!route.stops.some((s) => s.clientId === fromId)) continue;
      const hasInto = route.stops.some((s) => s.clientId === intoId);
      await ctx.db.patch(route._id, {
        stops: hasInto
          ? route.stops.filter((s) => s.clientId !== fromId)
          : route.stops.map((s) =>
              s.clientId === fromId ? { ...s, clientId: intoId, clientName: into.name } : s,
            ),
      });
    }
    await ctx.db.delete(fromId);
  },
});

/** For a client who moved: the next delivery records a new saved location. */
export const clearLocation = mutation({
  args: { clientId: v.id("clients") },
  handler: async (ctx, { clientId }) => {
    const { companyId } = await requireOffice(ctx);
    const client = await getOwned(ctx, companyId, clientId);
    if (!client) throw new ConvexError("El cliente ya no existe.");
    await ctx.db.patch(clientId, { location: undefined });
  },
});

/** The office sets the client's saved location (from the route builder). */
export const setLocation = mutation({
  args: {
    clientId: v.id("clients"),
    location: v.object({ lat: v.number(), lng: v.number() }),
  },
  handler: async (ctx, { clientId, location }) => {
    const { companyId } = await requireOffice(ctx);
    const client = await getOwned(ctx, companyId, clientId);
    if (!client) throw new ConvexError("El cliente ya no existe.");
    if (!isValidPoint(location)) throw new ConvexError("La ubicación no es válida.");
    await ctx.db.patch(clientId, { location });
  },
});
