/// <reference types="vite/client" />
// Shared by the Convex function tests (convex/*.test.ts). Convex doesn't deploy
// files with more than one dot in their name, so none of this reaches the backend.
import { convexTest } from "convex-test";
import type { FunctionArgs } from "convex/server";
import { vi } from "vitest";
import { api } from "./_generated/api";
import type { Doc, Id, TableNames } from "./_generated/dataModel";
import { isoDate, shiftDays } from "./lib/dates";
import schema from "./schema";

// Every function module, plus _generated (how convex-test finds this folder).
const modules = import.meta.glob(["./**/*.ts", "./**/*.js", "!./**/*.*.ts"]);

export const OWNER_EMAIL = "duena@example.com";
export const ADMIN_EMAIL = "oficina@example.com";
export const OFFICE_EMAIL = "auxiliar@example.com";
export const DRIVER_EMAIL = "chofer@example.com";
export const OTHER_DRIVER_EMAIL = "chofer2@example.com";
/** Signed in, in no company, and allowed to create one. */
export const CREATOR_EMAIL = "nueva-empresa@example.com";
/** Signed in, in no company, and not allowed to create one. */
export const OUTSIDER_EMAIL = "nadie@example.com";
export const RIVAL_ADMIN_EMAIL = "oficina@rival.example";
export const RIVAL_DRIVER_EMAIL = "chofer@rival.example";
export const SALES_EMAIL = "vendedora@example.com";
export const OTHER_SALES_EMAIL = "vendedor2@example.com";
export const RIVAL_SALES_EMAIL = "vendedor@rival.example";

/** Every date: for a list that is asked for by dates. */
export const ANY_TIME = { from: 0, to: Number.MAX_SAFE_INTEGER };

/** A point in Cozumel, and one about 1 km north of it. */
export const HERE = { lat: 20.5, lng: -86.95 };
export const FAR = { lat: 20.51, lng: -86.95 };

/**
 * An empty backend with two companies. The tests are about the first one, which
 * has an owner, an admin, someone from the office and two drivers; the second
 * one (in another time zone) is there so they can check nothing crosses over.
 * Two more people are signed in without being in any company.
 */
export async function setup() {
  vi.stubEnv("COMPANY_CREATOR_EMAILS", CREATOR_EMAIL);

  const t = convexTest(schema, modules);
  const company = (name: string, timeZone: string) =>
    t.run(
      async (ctx) => await ctx.db.insert("companies", { name, timeZone, phoneCountryCode: "52" }),
    );
  const companyId = await company("Bioclean Green Cozumel", "America/Cancun");
  const otherCompanyId = await company("Limpieza Rival", "America/Tijuana");

  /** Someone who has signed in, as a member of a company unless `member` is left out. */
  const person = (
    name: string,
    email: string,
    member?: { companyId: Id<"companies">; role: Doc<"members">["role"] },
  ) =>
    t.run(async (ctx) => {
      if (member) await ctx.db.insert("members", { ...member, email });
      return await ctx.db.insert("users", { name, email });
    });
  const ownerId = await person("Dueña", OWNER_EMAIL, { companyId, role: "owner" });
  const adminId = await person("Oficina", ADMIN_EMAIL, { companyId, role: "admin" });
  const officeId = await person("Auxiliar", OFFICE_EMAIL, { companyId, role: "office" });
  const driverId = await person("Chofer Uno", DRIVER_EMAIL, { companyId, role: "driver" });
  const otherDriverId = await person("Chofer Dos", OTHER_DRIVER_EMAIL, { companyId, role: "driver" });
  const rival = { companyId: otherCompanyId };
  const rivalAdminId = await person("Oficina Rival", RIVAL_ADMIN_EMAIL, { ...rival, role: "owner" });
  const rivalDriverId = await person("Chofer Rival", RIVAL_DRIVER_EMAIL, { ...rival, role: "driver" });
  const creatorId = await person("Emprendedora", CREATOR_EMAIL);
  const outsiderId = await person("Extraño", OUTSIDER_EMAIL);

  // Convex Auth puts "<userId>|<sessionId>" in the token's subject.
  const as = (id: Id<"users">) => t.withIdentity({ subject: `${id}|test` });

  /** Someone signs in with Google for the first time, in no company unless their email was given a role. */
  const signIn = async (name: string, email: string) => as(await person(name, email));

  /** A document as it is stored. */
  const row = <Table extends TableNames>(id: Id<Table>) =>
    t.run(async (ctx) => (await ctx.db.get(id))!) as Promise<Doc<Table>>;

  /** A user of the first company by their email, as the users page handles them. */
  const memberId = async (email: string) =>
    (
      await t.run(
        async (ctx) =>
          await ctx.db
            .query("members")
            .withIndex("by_company", (q) => q.eq("companyId", companyId))
            .collect(),
      )
    ).find((m) => m.email === email)!._id;

  /** A client of the first company that nobody delivered to yet, with or without a saved location. */
  const client = (name: string, location?: typeof HERE) =>
    t.run(
      async (ctx) =>
        await ctx.db.insert("clients", {
          companyId,
          name,
          normalizedName: name,
          deliveryCount: 0,
          location,
        }),
    );
  /** The client a delivery or a visit made, by its name as it is stored (in capitals). */
  const clientNamed = async (name: string) =>
    (await t.run(async (ctx) => await ctx.db.query("clients").collect())).find((c) => c.name === name)!;
  /** The names in the list the first driver picks from. */
  const driverSees = async () =>
    (await as(driverId).query(api.clients.list, {})).map((c) => c.name);

  /** A stored file, standing in for a photo taken on the phone. */
  const photo = () => t.run(async (ctx) => await ctx.storage.store(new Blob(["foto"])));

  /** Valid arguments for `deliveries.create`; each test overrides what it's about. */
  const deliveryArgs = async (overrides: Partial<DeliveryArgs> & { invoice?: string } = {}) => {
    const { invoice = "F-100", ...rest } = overrides;
    return {
      clientName: "Hotel Cozumel",
      invoices: [{ number: invoice, photoId: await photo() }],
      receiverPhotoId: await photo(),
      goodsPhotoIds: [await photo()],
      location: HERE,
      status: "exitosa" as const,
      notes: "",
      ...rest,
    } satisfies DeliveryArgs;
  };

  return {
    t,
    companyId,
    otherCompanyId,
    adminId,
    driverId,
    otherDriverId,
    rivalDriverId,
    asOwner: as(ownerId),
    asAdmin: as(adminId),
    asOffice: as(officeId),
    asDriver: as(driverId),
    asOtherDriver: as(otherDriverId),
    asRivalAdmin: as(rivalAdminId),
    asRivalDriver: as(rivalDriverId),
    asCreator: as(creatorId),
    asOutsider: as(outsiderId),
    as,
    signIn,
    row,
    memberId,
    client,
    clientNamed,
    driverSees,
    photo,
    deliveryArgs,
  };
}

type DeliveryArgs = {
  clientId?: Id<"clients">;
  clientName: string;
  invoices: { number: string; photoId: Id<"_storage">; followUp?: boolean }[];
  receiverPhotoId: Id<"_storage">;
  goodsPhotoIds?: Id<"_storage">[];
  /** Only sent by app versions from before several photos of the goods were allowed. */
  goodsPhotoId?: Id<"_storage">;
  location: { lat: number; lng: number };
  locationSource?: "guardada" | "modificada" | "nueva";
  driverPosition?: { lat: number; lng: number };
  vehicleId?: Id<"vehicles">;
  payment?: "pagado" | "credito";
  status: "exitosa" | "faltante" | "cambio_mercancia" | "cambio_factura" | "no_recibido";
  notes: string;
  clientNotes?: string;
  deliveredAt?: number;
  clientRequestId?: string;
};

type VisitArgs = FunctionArgs<typeof api.visits.report>;
type VisitClockArgs = FunctionArgs<typeof api.visits.record>;

/**
 * `setup()` plus salespeople: two in the first company, one in the second.
 * Apart from `setup()` because most tests count the members it creates.
 */
export async function setupVisits() {
  const base = await setup();
  const { t, companyId, otherCompanyId, photo, as } = base;
  const salesperson = async (name: string, email: string, company: Id<"companies">) => {
    const id = await t.run(async (ctx) => {
      await ctx.db.insert("members", { companyId: company, role: "sales", email });
      return await ctx.db.insert("users", { name, email });
    });
    return { id, as: as(id) };
  };
  const sales = await salesperson("Vendedora Uno", SALES_EMAIL, companyId);
  const otherSales = await salesperson("Vendedor Dos", OTHER_SALES_EMAIL, companyId);
  const rivalSales = await salesperson("Vendedor Rival", RIVAL_SALES_EMAIL, otherCompanyId);

  let requests = 0;
  /**
   * Valid arguments for `visits.record`: they arrived at a prospect's 21
   * minutes ago and are still there.
   */
  const arrivalArgs = (overrides: Partial<VisitClockArgs> = {}) =>
    ({
      clientRequestId: `visit-${++requests}`,
      arrivedAt: Date.now() - 21 * 60_000,
      location: HERE,
      clientName: "Hotel Cozumel",
      type: "prospecto",
      ...overrides,
    }) satisfies VisitClockArgs;
  /**
   * Valid arguments for `visits.report`, which also carries the visit's clock:
   * a whole visit of 20 minutes that ended a minute ago.
   */
  const visitArgs = async (overrides: Partial<VisitArgs> = {}) => {
    const now = Date.now();
    return {
      ...arrivalArgs(),
      leftAt: now - 60_000,
      reportedAt: now - 30_000,
      clientName: "Hotel Cozumel",
      type: "prospecto",
      storefrontPhotoId: await photo(),
      contact: { name: "Ana López", role: "Compras", whatsapp: "987 123 4567" },
      result: "cotizacion",
      nextStep: "Enviar cotización",
      followUpOn: shiftDays(isoDate(now, "America/Cancun"), 3),
      ...overrides,
    } satisfies VisitArgs;
  };

  return {
    ...base,
    salesId: sales.id,
    asSales: sales.as,
    asOtherSales: otherSales.as,
    rivalSalesId: rivalSales.id,
    asRivalSales: rivalSales.as,
    arrivalArgs,
    visitArgs,
  };
}
