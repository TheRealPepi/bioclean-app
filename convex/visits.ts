import { ConvexError, v, type ObjectType } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { findOrCreateClient } from "./clients";
import { capabilitiesFor, displayName, getCompany, getOwned, requireVisits } from "./lib/access";
import { isoDate } from "./lib/dates";
import { visitRow, visitSummary } from "./lib/rows";
import { cleanName, cleanPhone, cleanText } from "./lib/text";
import {
  isVisitOpen,
  mergeVisitFacts,
  reportProblem,
  resultFields,
  timeAfterArrival,
  visitTypeFor,
} from "./lib/visits";
import { locationObj, visitRejection, visitResult, visitType } from "./schema";

// The salespeople's visits to clients and prospects (`requireVisits` says who
// can do what with them). A visit has three moments, each its own on the
// phone: arriving (they say who they're visiting and photograph the storefront),
// leaving ("Terminar visita") and the report of how it went, filled in whenever suits.
// The phone sends each as it happens, or later if it had no signal, so the
// office sees who is where.
//
// Phones keep what they couldn't send for as long as they have no signal: the
// arguments of `record` and `report` can gain optional ones, never lose or
// change one.

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireVisits(ctx, "visit");
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * The visit's clock and who it is with, as far as the phone knows them; it
 * sends all of it every time.
 */
const factsArgs = {
  /** Made on the phone on arriving: which visit this is about. */
  clientRequestId: v.string(),
  arrivedAt: v.number(),
  location: v.optional(locationObj),
  leftAt: v.optional(v.number()),
  leftLocation: v.optional(locationObj),
  departureMissed: v.optional(v.boolean()),
  discardedAt: v.optional(v.number()),
  /** Who they said they were visiting when they arrived. */
  clientId: v.optional(v.id("clients")),
  clientName: v.optional(v.string()),
  /** Missing when the phone didn't know the client yet: then it is set here. */
  type: v.optional(visitType),
};

type VisitArrival = ObjectType<typeof factsArgs>;

/**
 * Who the salesperson said they were visiting, to keep with a visit that has
 * no client yet; null if they didn't say. Nothing is refused and no client is
 * made here: a visit they then discard must leave no prospect behind. The
 * report is what settles the client (`report`).
 */
async function arrivalClient(
  ctx: MutationCtx,
  companyId: Id<"companies">,
  args: VisitArrival,
  arrivedAt: number,
) {
  // A client that isn't this company's is treated like one that was deleted:
  // the visit keeps the name only.
  const client = await getOwned(ctx, companyId, args.clientId);
  const clientName = client?.name ?? cleanName(args.clientName ?? "");
  if (!clientName) return null;
  // The phone says the type when it knows the client. From a route stop it may
  // not yet (the list wasn't on it): then it is what the client was on arriving.
  const type = args.type ?? (client ? visitTypeFor(client, arrivedAt) : undefined);
  return { clientId: client?._id, clientName, type };
}

/**
 * Saves what the phone knows of a visit's clock, creating the visit the first
 * time. It takes whatever it's told and never refuses it for the order things
 * came in: these are things that already happened, and the phone can't ask
 * the salesperson again.
 */
async function upsertVisit(
  ctx: MutationCtx,
  user: Doc<"users">,
  companyId: Id<"companies">,
  args: VisitArrival,
) {
  if (!args.clientRequestId) throw new ConvexError("La visita no se guardó bien en el teléfono.");

  // Only the salesperson's own visit counts: two phones may make the same id.
  const stored = await ctx.db
    .query("visits")
    .withIndex("by_company_request", (q) =>
      q
        .eq("companyId", companyId)
        .eq("salespersonId", user._id)
        .eq("clientRequestId", args.clientRequestId),
    )
    .first();
  const now = Date.now();
  const facts = mergeVisitFacts(stored, args, now);

  if (stored) {
    // A retry, or nothing new: the row isn't touched.
    const unchanged = mergeVisitFacts(stored, { arrivedAt: stored.arrivedAt }, now);
    if (JSON.stringify(facts) !== JSON.stringify(unchanged)) await ctx.db.patch(stored._id, facts);
    // The first client they said stays, until the report settles it.
    let type = stored.type;
    if (stored.clientName === undefined && stored.reportedAt === undefined) {
      const client = await arrivalClient(ctx, companyId, args, stored.arrivedAt);
      if (client) {
        await ctx.db.patch(stored._id, client);
        type = client.type;
      }
    }
    return {
      _id: stored._id,
      arrivedAt: stored.arrivedAt,
      discardedAt: facts.discardedAt,
      reportedAt: stored.reportedAt,
      type,
    };
  }

  // They can only be in one place: arriving here means they left wherever
  // they were before without saying when. The phone marks that itself; this
  // is for the visits it no longer has (another phone, a reinstalled app).
  const earlier = await ctx.db
    .query("visits")
    .withIndex("by_company_salesperson", (q) =>
      q.eq("companyId", companyId).eq("salespersonId", user._id).lte("arrivedAt", facts.arrivedAt),
    )
    .order("desc")
    .take(20);
  for (const visit of earlier) {
    if (isVisitOpen(visit)) await ctx.db.patch(visit._id, { departureMissed: true });
  }

  const client = await arrivalClient(ctx, companyId, args, facts.arrivedAt);
  const _id = await ctx.db.insert("visits", {
    companyId,
    salespersonId: user._id,
    salespersonName: displayName(user),
    clientRequestId: args.clientRequestId,
    ...facts,
    ...client,
  });
  return {
    _id,
    arrivedAt: facts.arrivedAt,
    discardedAt: facts.discardedAt,
    reportedAt: undefined,
    type: client?.type,
  };
}

/** They arrived, left ("Terminar visita"), missed the departure or discarded: the visit's clock moved on. */
export const record = mutation({
  args: factsArgs,
  handler: async (ctx, args) => {
    const { user, companyId } = await requireVisits(ctx, "visit");
    return (await upsertVisit(ctx, user, companyId, args))._id;
  },
});

/**
 * The report of a visit: who they saw and how it went. Saved once; a second
 * one for the same visit changes nothing. Unlike the clock, a report with
 * something wrong in it is refused, and the phone shows why.
 */
export const report = mutation({
  args: {
    ...factsArgs,
    /** When they saved the report on the phone. */
    reportedAt: v.number(),
    clientName: v.string(),
    storefrontPhotoId: v.id("_storage"),
    cardPhotoId: v.optional(v.id("_storage")),
    contact: v.object({ name: v.string(), role: v.string(), whatsapp: v.string() }),
    result: visitResult,
    orderAmount: v.optional(v.number()),
    rejectionReason: v.optional(visitRejection),
    nextStep: v.optional(v.string()),
    followUpOn: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, companyId } = await requireVisits(ctx, "visit");
    // The phone sends the clock on its own first (`record`), so refusing the
    // report below never loses an arrival or a departure.
    const visit = await upsertVisit(ctx, user, companyId, args);
    // A retry of an upload whose response got lost: it's already saved. And a
    // discarded visit has nothing to report.
    if (visit.reportedAt !== undefined || visit.discardedAt !== undefined) return visit._id;

    const company = await getCompany(ctx, companyId);
    const problem = reportProblem(
      { ...args, visitDay: isoDate(visit.arrivedAt, company.timeZone) },
      company.phoneCountryCode,
    );
    if (problem) throw new ConvexError(problem);

    for (const photoId of [args.storefrontPhotoId, args.cardPhotoId]) {
      if (photoId && (await ctx.db.system.get(photoId)) === null) {
        throw new ConvexError("Una de las fotos no se subió correctamente. Inténtalo de nuevo.");
      }
    }

    // A client that isn't this company's is treated like one that was deleted:
    // the visit is saved under the name instead. A new name is a prospect.
    const selected = await getOwned(ctx, companyId, args.clientId);
    const client =
      selected ?? (await findOrCreateClient(ctx, companyId, args.clientName, { prospect: true }));
    // As the phone said it or, from one that didn't know the client, as it was
    // set on arriving. Worked out here only for a visit that never said who it
    // was with until now, and before the order below changes what the client is.
    const type = args.type ?? visit.type ?? visitTypeFor(client, visit.arrivedAt);
    // They ordered: the driver has to find them to deliver it.
    if (client.prospect && args.result === "pedido") {
      await ctx.db.patch(client._id, { prospect: undefined });
    }

    await ctx.db.patch(visit._id, {
      reportedAt: timeAfterArrival(args.reportedAt, visit.arrivedAt, Date.now()),
      clientId: client._id,
      clientName: client.name,
      type,
      storefrontPhotoId: args.storefrontPhotoId,
      cardPhotoId: args.cardPhotoId,
      contact: {
        name: cleanText(args.contact.name),
        role: cleanText(args.contact.role),
        whatsapp: cleanPhone(args.contact.whatsapp, company.phoneCountryCode),
      },
      result: args.result,
      ...resultFields(args),
    });
    return visit._id;
  },
});

/** The current salesperson's latest visits, newest first. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const { user, companyId } = await requireVisits(ctx, "visit");
    const visits = await ctx.db
      .query("visits")
      .withIndex("by_company_salesperson", (q) =>
        q.eq("companyId", companyId).eq("salespersonId", user._id),
      )
      .order("desc")
      .take(50);
    // With the phone's id, so the phone can tell which ones it still holds.
    return visits.map((visit) => ({ ...visitSummary(visit), clientRequestId: visit.clientRequestId }));
  },
});

/**
 * Office table: every visit of the company that started in [from, to), newest
 * first. With `clientId`, only that client's.
 */
export const list = query({
  args: { from: v.number(), to: v.number(), clientId: v.optional(v.string()) },
  handler: async (ctx, { from, to, clientId }) => {
    const { companyId } = await requireVisits(ctx, "office");
    if (clientId !== undefined) {
      // From a URL: one that isn't a client of this company has no visits.
      const client = await getOwned(ctx, companyId, ctx.db.normalizeId("clients", clientId));
      if (!client) return [];
      const ofClient = await ctx.db
        .query("visits")
        .withIndex("by_client", (q) =>
          q.eq("clientId", client._id).gte("arrivedAt", from).lt("arrivedAt", to),
        )
        .order("desc")
        .take(5000);
      return ofClient.map(visitRow);
    }
    const visits = await ctx.db
      .query("visits")
      .withIndex("by_company_arrived", (q) =>
        q.eq("companyId", companyId).gte("arrivedAt", from).lt("arrivedAt", to),
      )
      .order("desc")
      .take(5000);
    return visits.map(visitRow);
  },
});

/** One visit with its photos: any of the company's for the office, their own for a salesperson. */
export const get = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { user, role, companyId } = await requireVisits(ctx, "visit", "office");
    const isOffice = capabilitiesFor(role).includes("office");
    const visit = await getOwned(ctx, companyId, ctx.db.normalizeId("visits", args.id));
    if (!visit || (!isOffice && visit.salespersonId !== user._id)) return null;
    return {
      ...visitSummary(visit),
      // To open the client's page, which is the office's alone.
      clientId: isOffice ? (visit.clientId ?? null) : null,
      salespersonName: visit.salespersonName,
      location: visit.location ?? null,
      leftLocation: visit.leftLocation ?? null,
      // Files aren't tied to a company: only whoever can open the visit gets their URLs.
      storefrontPhotoUrl: visit.storefrontPhotoId
        ? await ctx.storage.getUrl(visit.storefrontPhotoId)
        : null,
      cardPhotoUrl: visit.cardPhotoId ? await ctx.storage.getUrl(visit.cardPhotoId) : null,
      contact: visit.contact ? { ...visit.contact, whatsapp: visit.contact.whatsapp ?? null } : null,
      rejectionReason: visit.rejectionReason ?? null,
      nextStep: visit.nextStep ?? null,
    };
  },
});
