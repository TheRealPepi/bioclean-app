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
import { userByEmail } from "./members";

/** How many deliveries someone has registered in the company, and when the last one was. */
async function deliveryStats(ctx: QueryCtx, companyId: Id<"companies">, userId: Id<"users">) {
  const deliveries = await ctx.db
    .query("deliveries")
    .withIndex("by_company_driver", (q) => q.eq("companyId", companyId).eq("driverId", userId))
    .order("desc")
    .collect();
  const last = deliveries[0];
  return { count: deliveries.length, lastAt: last ? (last.deliveredAt ?? last._creationTime) : null };
}

/** The same for a salesperson's visits. One they cancelled doesn't count. */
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
      },
      canCreateCompany: member === null && canCreateCompany(user.email),
    };
  },
});

/**
 * Everyone in the company who registers deliveries (the drivers, plus anyone
 * from the office who has delivered), and the drivers who were given access
 * but have never signed in.
 */
export const listDrivers = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireOffice(ctx);
    const members = await ctx.db
      .query("members")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();

    const drivers = [];
    const pendingEmails = [];
    for (const member of members) {
      // Not even one who delivered before: a salesperson's routes are of visits,
      // and the route builder lists them apart (`listSalespeople`).
      if (member.role === "sales") continue;
      const user = await userByEmail(ctx, member.email);
      if (!user) {
        if (member.role === "driver") pendingEmails.push(member.email);
        continue;
      }
      const { count, lastAt } = await deliveryStats(ctx, companyId, user._id);
      if (member.role !== "driver" && count === 0) continue;
      drivers.push({
        _id: user._id,
        name: displayName(user),
        email: user.email ?? null,
        image: user.image ?? null,
        deliveryCount: count,
        lastDeliveryAt: lastAt,
      });
    }
    drivers.sort((a, b) => a.name.localeCompare(b.name, "es"));
    pendingEmails.sort();

    return { drivers, pendingEmails };
  },
});

/**
 * The Empleados page: the people who work outside the office, each with one
 * type that says what they are counted by. A salesperson by their visits; a
 * driver, and anyone from the office who has delivered, by their deliveries.
 * What someone did under a role they no longer have isn't counted. Plus the
 * drivers and salespeople who were given access but have never signed in.
 */
export const listEmployees = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireOffice(ctx);
    const members = await ctx.db
      .query("members")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();

    const employees = [];
    const pending: { email: string; role: "driver" | "sales" }[] = [];
    for (const member of members) {
      const role: Role = member.role;
      const type: "driver" | "sales" = role === "sales" ? "sales" : "driver";
      const user = await userByEmail(ctx, member.email);
      if (!user) {
        if (role === "driver" || role === "sales") pending.push({ email: member.email, role });
        continue;
      }
      const stats =
        type === "sales"
          ? await visitStats(ctx, companyId, user._id)
          : await deliveryStats(ctx, companyId, user._id);
      if (role !== "driver" && role !== "sales" && stats.count === 0) continue;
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
    employees.sort((a, b) => a.name.localeCompare(b.name, "es"));
    pending.sort((a, b) => a.email.localeCompare(b.email));

    return { employees, pending };
  },
});

/**
 * The company's salespeople who have signed in, for the filter of the visits
 * table and to give them routes.
 */
export const listSalespeople = query({
  args: {},
  handler: async (ctx) => {
    const { companyId } = await requireVisits(ctx, "office");
    const members = await ctx.db
      .query("members")
      .withIndex("by_company", (q) => q.eq("companyId", companyId))
      .collect();
    const salespeople = [];
    for (const member of members) {
      if (member.role !== "sales") continue;
      const user = await userByEmail(ctx, member.email);
      if (user) salespeople.push({ _id: user._id, name: displayName(user) });
    }
    return salespeople.sort((a, b) => a.name.localeCompare(b.name, "es"));
  },
});
