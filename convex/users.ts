import type { Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import {
  canCreateCompany,
  capabilitiesFor,
  displayName,
  getCompany,
  getViewer,
  legacyRole,
  requireOffice,
  requireVisits,
  type Role,
} from "./lib/access";
import { logoOf } from "./companies";
import { deliveredAt } from "./lib/rows";
import { byName } from "./lib/text";
import { companyMembers, userByEmail } from "./members";

/** How many deliveries someone has registered in the company, and when the last one was. */
async function deliveryStats(ctx: QueryCtx, companyId: Id<"companies">, userId: Id<"users">) {
  const deliveries = await ctx.db
    .query("deliveries")
    .withIndex("by_company_driver", (q) => q.eq("companyId", companyId).eq("driverId", userId))
    .order("desc")
    .collect();
  const last = deliveries[0];
  return { count: deliveries.length, lastAt: last ? deliveredAt(last) : null };
}

/** The same for a salesperson's visits. One they discarded doesn't count. */
async function visitStats(ctx: QueryCtx, companyId: Id<"companies">, userId: Id<"users">) {
  const visits = (
    await ctx.db
      .query("visits")
      .withIndex("by_company_salesperson", (q) =>
        q.eq("companyId", companyId).eq("salespersonId", userId),
      )
      .order("desc")
      .collect()
  ).filter((visit) => visit.discardedAt === undefined);
  return { count: visits.length, lastAt: visits[0]?.arrivedAt ?? null };
}

/**
 * The signed-in user, their role and their company. Someone who isn't a member
 * of any company gets null in those: the app shows them the "no access" screen,
 * or the form to create a company if `canCreateCompany`.
 */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewer(ctx);
    if (viewer === null) return null;
    const { user, member } = viewer;
    const company = member && (await getCompany(ctx, member.companyId));

    return {
      _id: user._id,
      name: displayName(user),
      email: user.email ?? null,
      image: user.image ?? null,
      // "admin" or "driver": all that app versions from before companies know
      // (null for a salesperson, whom they have no screen for).
      role: legacyRole(member?.role),
      memberRole: member?.role ?? null,
      can: capabilitiesFor(member?.role),
      company: company && {
        _id: company._id,
        name: company.name,
        timeZone: company.timeZone,
        phoneCountryCode: company.phoneCountryCode,
        serviceArea: company.serviceArea ?? null,
        logo: await logoOf(ctx, company),
      },
      canCreateCompany: member === null && canCreateCompany(user.email),
    };
  },
});

/**
 * Everyone in the company who registers deliveries (the drivers, those who
 * also visit, plus anyone from the office who has delivered), and the drivers
 * who were given access but have never signed in.
 */
export const listDrivers = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireOffice(ctx);
    const members = await companyMembers(ctx, companyId);

    const drivers = [];
    const pendingEmails = [];
    for (const member of members) {
      // Not even one who delivered before: a salesperson's routes are of visits,
      // and the route builder lists them apart (`listSalespeople`).
      if (member.role === "sales") continue;
      // A driver, or someone who both delivers and visits.
      const delivers = capabilitiesFor(member.role).includes("deliver");
      const user = await userByEmail(ctx, member.email);
      if (!user) {
        if (delivers) pendingEmails.push(member.email);
        continue;
      }
      const { count, lastAt } = await deliveryStats(ctx, companyId, user._id);
      if (!delivers && count === 0) continue;
      drivers.push({
        _id: user._id,
        name: displayName(user),
        email: user.email ?? null,
        image: user.image ?? null,
        deliveryCount: count,
        lastDeliveryAt: lastAt,
      });
    }
    drivers.sort(byName);
    pendingEmails.sort();

    return { drivers, pendingEmails };
  },
});

/** The roles of who works outside the office, on the phone. */
type FieldRole = Extract<Role, "driver" | "sales" | "driverSales">;
const isFieldRole = (role: Role): role is FieldRole =>
  role === "driver" || role === "sales" || role === "driverSales";

/**
 * The Empleados page: the people who work outside the office, one row for each
 * type of work they do, which says what that row counts. A salesperson by
 * their visits; a driver, and anyone from the office who has delivered, by
 * their deliveries; someone who does both has a row of each. What someone did
 * under a role they no longer have isn't counted. Plus the drivers and
 * salespeople who were given access but have never signed in.
 */
export const listEmployees = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireOffice(ctx);
    const members = await companyMembers(ctx, companyId);

    const employees = [];
    const pending: { email: string; role: FieldRole }[] = [];
    for (const member of members) {
      const role: Role = member.role;
      const can = capabilitiesFor(role);
      // Whose home screen is a phone app; the office only counts once it has delivered.
      const inTheField = can.includes("deliver") || can.includes("visit");
      const user = await userByEmail(ctx, member.email);
      if (!user) {
        if (isFieldRole(role)) pending.push({ email: member.email, role });
        continue;
      }
      const types: ("driver" | "sales")[] = [
        ...(can.includes("deliver") || !can.includes("visit") ? (["driver"] as const) : []),
        ...(can.includes("visit") ? (["sales"] as const) : []),
      ];
      for (const type of types) {
        const stats =
          type === "sales"
            ? await visitStats(ctx, companyId, user._id)
            : await deliveryStats(ctx, companyId, user._id);
        if (!inTheField && stats.count === 0) continue;
        employees.push({
          _id: user._id,
          name: displayName(user),
          email: user.email ?? null,
          image: user.image ?? null,
          role,
          type,
          activityCount: stats.count,
          lastActivityAt: stats.lastAt,
        });
      }
    }
    employees.sort(byName);
    pending.sort((a, b) => a.email.localeCompare(b.email));

    return { employees, pending };
  },
});

/**
 * The company's salespeople who have signed in (also those who deliver too),
 * for the filter of the visits table and to give them routes.
 */
export const listSalespeople = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireVisits(ctx, "office");
    const members = await companyMembers(ctx, companyId);
    const salespeople = [];
    for (const member of members) {
      if (!capabilitiesFor(member.role).includes("visit")) continue;
      const user = await userByEmail(ctx, member.email);
      if (user) salespeople.push({ _id: user._id, name: displayName(user) });
    }
    return salespeople.sort(byName);
  },
});
