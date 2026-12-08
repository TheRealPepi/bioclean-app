// @vitest-environment edge-runtime
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { MAX_ROUTE_STOPS, ROUTE_KEEP_MS, ROUTE_TTL_MS } from "./lib/routes";
import { DRIVER_EMAIL, FAR, HERE, SALES_EMAIL, setup, setupVisits } from "./test.setup";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

afterEach(() => {
  vi.useRealTimers();
});

test("a route needs a driver with access and stops that can be reached", async () => {
  const { t, asAdmin, asDriver, driverId, rivalDriverId, client } = await setup();
  const hotel = await client("HOTEL", HERE);
  const noLocation = await client("TIENDA NUEVA");
  const create = (stops: { clientId: typeof hotel; location?: typeof HERE }[], driver = driverId) =>
    asAdmin.mutation(api.routes.create, { driverId: driver, stops, returnToBase: false });

  await expect(create([])).rejects.toThrow("Elige al menos un cliente");
  await expect(create([{ clientId: hotel }, { clientId: hotel }])).rejects.toThrow(
    "cliente repetido",
  );
  await expect(create([{ clientId: noLocation }])).rejects.toThrow("no tiene ubicación");
  await expect(
    create([{ clientId: noLocation, location: { lat: 200, lng: 0 } }]),
  ).rejects.toThrow("no es válida");

  const many = await Promise.all(
    Array.from({ length: MAX_ROUTE_STOPS + 1 }, (_, i) => client(`CLIENTE ${i}`, HERE)),
  );
  await expect(create(many.map((clientId) => ({ clientId })))).rejects.toThrow("hasta 25 paradas");

  const outsider = await t.run(
    async (ctx) => await ctx.db.insert("users", { email: "ya-no-trabaja@example.com" }),
  );
  await expect(create([{ clientId: hotel }], outsider)).rejects.toThrow("ya no tiene acceso");
  // Having access to another company doesn't count.
  await expect(create([{ clientId: hotel }], rivalDriverId)).rejects.toThrow("ya no tiene acceso");

  await expect(
    asDriver.mutation(api.routes.create, {
      driverId,
      stops: [{ clientId: hotel }],
      returnToBase: false,
    }),
  ).rejects.toThrow("Solo el administrador");

  expect(await asAdmin.query(api.routes.listAdmin, {})).toEqual([]);
});

test("a route copies each client's location, or the one the office chose for it", async () => {
  const { asAdmin, driverId, client } = await setup();
  const hotel = await client("HOTEL", HERE);
  const noLocation = await client("TIENDA NUEVA");
  await asAdmin.mutation(api.settings.setBase, { base: FAR });

  await asAdmin.mutation(api.routes.create, {
    driverId,
    stops: [{ clientId: noLocation, location: FAR }, { clientId: hotel }],
    returnToBase: true,
  });

  const [route] = await asAdmin.query(api.routes.listAdmin, {});
  expect(route).toMatchObject({
    kind: "deliveries",
    driverName: "Chofer Uno",
    base: FAR,
    returnToBase: true,
  });
  expect(route.expiresAt - route.createdAt).toBeCloseTo(ROUTE_TTL_MS, -3);
  expect(route.stops).toEqual([
    { clientId: noLocation, clientName: "TIENDA NUEVA", location: FAR, customLocation: true, done: false },
    { clientId: hotel, clientName: "HOTEL", location: HERE, customLocation: false, done: false },
  ]);
});

test("a stop counts as delivered once the client gets a delivery after the route was made", async () => {
  // The test moves the clock itself: this is about what happened before and after.
  vi.useFakeTimers({ toFake: ["Date"] });
  const { asAdmin, asDriver, asOtherDriver, driverId, client, deliveryArgs } = await setup();
  const hotel = await client("HOTEL", HERE);
  const restaurant = await client("RESTAURANTE", FAR);
  const deliver = async (clientId: typeof hotel, invoice: string) =>
    asDriver.mutation(
      api.deliveries.create,
      await deliveryArgs({ clientId, clientName: "", invoice }),
    );

  // A delivery to the restaurant earlier today has nothing to do with the route.
  await deliver(restaurant, "F-1");
  vi.setSystemTime(Date.now() + HOUR_MS);
  await asAdmin.mutation(api.routes.create, {
    driverId,
    stops: [{ clientId: hotel }, { clientId: restaurant }],
    returnToBase: false,
  });
  // `delivered` is the same thing, for app versions from before visit routes.
  const delivered = async () =>
    (await asDriver.query(api.routes.listMine, {}))[0].stops.map((s) => {
      expect(s.delivered).toBe(s.done);
      return s.done;
    });

  expect(await delivered()).toEqual([false, false]);
  vi.setSystemTime(Date.now() + HOUR_MS);
  await deliver(hotel, "F-2");
  expect(await delivered()).toEqual([true, false]);

  // Each driver sees only their own routes.
  expect(await asOtherDriver.query(api.routes.listMine, {})).toEqual([]);
});

test("a salesperson's route is one of visits: a visit ticks a stop off, a delivery doesn't", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { asAdmin, asDriver, asSales, asOtherSales, salesId, client, deliveryArgs, arrivalArgs } =
    await setupVisits();
  const hotel = await client("HOTEL", HERE);
  const restaurant = await client("RESTAURANTE", FAR);
  const visit = (clientId: typeof hotel, clientName: string) =>
    arrivalArgs({ clientId, clientName, type: "cliente_actual", arrivedAt: Date.now() });

  // A visit to the restaurant earlier today has nothing to do with the route.
  await asSales.mutation(api.visits.record, visit(restaurant, "RESTAURANTE"));
  vi.setSystemTime(Date.now() + HOUR_MS);
  await asAdmin.mutation(api.routes.create, {
    driverId: salesId,
    stops: [{ clientId: hotel }, { clientId: restaurant }],
    returnToBase: false,
  });
  expect((await asAdmin.query(api.routes.listAdmin, {}))[0]).toMatchObject({
    kind: "visits",
    driverName: "Vendedora Uno",
  });
  const done = async () =>
    (await asSales.query(api.routes.listMine, {}))[0].stops.map((s) => s.done);
  expect(await done()).toEqual([false, false]);

  vi.setSystemTime(Date.now() + HOUR_MS);
  await asDriver.mutation(
    api.deliveries.create,
    await deliveryArgs({ clientId: hotel, clientName: "", invoice: "F-2" }),
  );
  expect(await done()).toEqual([false, false]);

  // Done on arriving, before the report. A cancelled visit doesn't count.
  const arrival = visit(hotel, "HOTEL");
  await asSales.mutation(api.visits.record, arrival);
  expect(await done()).toEqual([true, false]);
  await asSales.mutation(api.visits.record, { ...arrival, discardedAt: Date.now() });
  expect(await done()).toEqual([false, false]);

  // Each one sees only their own routes.
  expect(await asOtherSales.query(api.routes.listMine, {})).toEqual([]);
  expect(await asDriver.query(api.routes.listMine, {})).toEqual([]);
});

test("a route given to someone of the other role changes kind", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { t, companyId, asAdmin, asDriver, asSales, driverId, salesId, client, arrivalArgs } =
    await setupVisits();
  const hotel = await client("HOTEL", HERE);
  const route = { stops: [{ clientId: hotel }], returnToBase: false };
  const routeId = await asAdmin.mutation(api.routes.create, { ...route, driverId });

  // A visit there doesn't make the delivery.
  vi.setSystemTime(Date.now() + HOUR_MS);
  await asSales.mutation(
    api.visits.record,
    arrivalArgs({ clientId: hotel, clientName: "HOTEL", type: "cliente_actual", arrivedAt: Date.now() }),
  );
  expect(await asDriver.query(api.routes.listMine, {})).toMatchObject([
    { kind: "deliveries", stops: [{ done: false }] },
  ]);
  expect(await asSales.query(api.routes.listMine, {})).toEqual([]);

  await asAdmin.mutation(api.routes.update, { ...route, routeId, driverId: salesId });
  expect(await asDriver.query(api.routes.listMine, {})).toEqual([]);
  expect(await asSales.query(api.routes.listMine, {})).toMatchObject([
    { kind: "visits", stops: [{ done: true }] },
  ]);

  // A route from before salespeople had them says nothing of its kind.
  await t.run(async (ctx) => {
    const { kind: _, ...before } = (await ctx.db.get(routeId))!;
    await ctx.db.replace(routeId, { ...before, companyId, driverId, driverName: "Chofer Uno" });
  });
  expect(await asDriver.query(api.routes.listMine, {})).toMatchObject([
    { kind: "deliveries", stops: [{ done: false }] },
  ]);
});

test("editing a route keeps when it expires, and an expired route can't be edited", async () => {
  const { t, asAdmin, driverId, otherDriverId, client } = await setup();
  const hotel = await client("HOTEL", HERE);
  const restaurant = await client("RESTAURANTE", FAR);
  const routeId = await asAdmin.mutation(api.routes.create, {
    driverId,
    stops: [{ clientId: hotel }],
    returnToBase: false,
  });
  const saved = async () => (await t.run(async (ctx) => await ctx.db.get(routeId)))!;
  const { expiresAt } = await saved();
  const changes = {
    routeId,
    driverId: otherDriverId,
    stops: [{ clientId: restaurant }, { clientId: hotel }],
    returnToBase: false,
  };

  await asAdmin.mutation(api.routes.update, changes);
  expect(await saved()).toMatchObject({ driverId: otherDriverId, driverName: "Chofer Dos", expiresAt });
  expect((await saved()).stops.map((s) => s.clientId)).toEqual([restaurant, hotel]);

  await t.run(async (ctx) => await ctx.db.patch(routeId, { expiresAt: Date.now() - HOUR_MS }));
  await expect(asAdmin.mutation(api.routes.update, changes)).rejects.toThrow("ya venció");
});

test("the daily cleanup deletes only routes that expired more than 30 days ago", async () => {
  const { t, companyId, driverId } = await setup();
  const route = (expiresAt: number) =>
    t.run(
      async (ctx) =>
        await ctx.db.insert("routes", {
          companyId,
          driverId,
          driverName: "Chofer Uno",
          stops: [],
          returnToBase: false,
          expiresAt,
        }),
    );
  const old = await route(Date.now() - ROUTE_KEEP_MS - DAY_MS);
  const recent = await route(Date.now() - DAY_MS);
  const active = await route(Date.now() + DAY_MS);

  expect(await t.mutation(internal.routes.purgeExpired, {})).toEqual({ deleted: 1 });

  const left = await t.run(async (ctx) => await ctx.db.query("routes").collect());
  expect(left.map((r) => r._id)).toEqual([recent, active]);
  expect(left.map((r) => r._id)).not.toContain(old);
});

test("only the office plans routes: a salesperson or a driver can't make, change or delete one", async () => {
  const { asAdmin, asOffice, asDriver, asSales, driverId, salesId, client } = await setupVisits();
  const hotel = await client("HOTEL", HERE);
  const route = { stops: [{ clientId: hotel }], returnToBase: false };
  const routeId = await asAdmin.mutation(api.routes.create, { ...route, driverId: salesId });

  const refused = "Solo el administrador";
  for (const who of [asSales, asDriver]) {
    await expect(who.mutation(api.routes.create, { ...route, driverId: salesId })).rejects.toThrow(refused);
    await expect(who.mutation(api.routes.update, { ...route, routeId, driverId })).rejects.toThrow(refused);
    await expect(who.mutation(api.routes.remove, { routeId })).rejects.toThrow(refused);
    await expect(who.query(api.routes.listAdmin, {})).rejects.toThrow(refused);
  }
  // It is still there, and still the salesperson's.
  expect(await asSales.query(api.routes.listMine, {})).toMatchObject([{ _id: routeId, kind: "visits" }]);

  // Anyone from the office deletes it, and it is gone from the phone too.
  await asOffice.mutation(api.routes.remove, { routeId });
  expect(await asAdmin.query(api.routes.listAdmin, {})).toEqual([]);
  expect(await asSales.query(api.routes.listMine, {})).toEqual([]);
  // Deleted again from another tab: there is nothing left to do, and nothing to complain about.
  await asOffice.mutation(api.routes.remove, { routeId });
});

test("a route given back to a driver is one of deliveries again", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { asAdmin, asDriver, asSales, driverId, salesId, client, deliveryArgs, arrivalArgs } =
    await setupVisits();
  const hotel = await client("HOTEL", HERE);
  const route = { stops: [{ clientId: hotel }], returnToBase: false };
  const routeId = await asAdmin.mutation(api.routes.create, { ...route, driverId: salesId });

  vi.setSystemTime(Date.now() + HOUR_MS);
  await asSales.mutation(
    api.visits.record,
    arrivalArgs({ clientId: hotel, clientName: "HOTEL", type: "cliente_actual", arrivedAt: Date.now() }),
  );
  expect(await asSales.query(api.routes.listMine, {})).toMatchObject([
    { kind: "visits", stops: [{ done: true }] },
  ]);

  // The visit made there doesn't count as the delivery.
  await asAdmin.mutation(api.routes.update, { ...route, routeId, driverId });
  expect(await asSales.query(api.routes.listMine, {})).toEqual([]);
  expect(await asDriver.query(api.routes.listMine, {})).toMatchObject([
    { _id: routeId, kind: "deliveries", driverName: "Chofer Uno", stops: [{ done: false, delivered: false }] },
  ]);
  expect(await asAdmin.query(api.routes.listAdmin, {})).toMatchObject([{ _id: routeId, kind: "deliveries" }]);

  vi.setSystemTime(Date.now() + HOUR_MS);
  await asDriver.mutation(
    api.deliveries.create,
    await deliveryArgs({ clientId: hotel, clientName: "", invoice: "F-1" }),
  );
  expect(await asDriver.query(api.routes.listMine, {})).toMatchObject([
    { kind: "deliveries", stops: [{ done: true, delivered: true }] },
  ]);
});

test("a route is of the work its person does now: one from before they changed role is not theirs to do", async () => {
  const { asAdmin, asSales, salesId, memberId, client } = await setupVisits();
  const hotel = await client("HOTEL", HERE);
  await asAdmin.mutation(api.routes.create, {
    driverId: salesId,
    stops: [{ clientId: hotel }],
    returnToBase: false,
  });
  expect(await asSales.query(api.routes.listMine, {})).toHaveLength(1);

  // The salesperson becomes a driver: a route of visits is no longer theirs.
  const member = await memberId(SALES_EMAIL);
  await asAdmin.mutation(api.members.setRole, { memberId: member, role: "driver" });
  expect(await asSales.query(api.routes.listMine, {})).toEqual([]);
  // The office still has it, as what it was made for.
  expect(await asAdmin.query(api.routes.listAdmin, {})).toMatchObject([
    { kind: "visits", driverName: "Vendedora Uno" },
  ]);

  await asAdmin.mutation(api.members.setRole, { memberId: member, role: "sales" });
  expect(await asSales.query(api.routes.listMine, {})).toHaveLength(1);
});

test("someone from the office who also delivers gets their route as a driver does", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { asAdmin, asOffice, asDriver, adminId, client, deliveryArgs } = await setup();
  const hotel = await client("HOTEL", HERE);
  await asAdmin.mutation(api.routes.create, {
    driverId: adminId,
    stops: [{ clientId: hotel }],
    returnToBase: false,
  });
  const mine = () => asAdmin.query(api.routes.listMine, {});

  expect(await mine()).toMatchObject([
    { kind: "deliveries", driverName: "Oficina", stops: [{ clientName: "HOTEL", done: false }] },
  ]);
  // It is theirs alone: not the rest of the office's, nor the drivers'.
  expect(await asOffice.query(api.routes.listMine, {})).toEqual([]);
  expect(await asDriver.query(api.routes.listMine, {})).toEqual([]);

  vi.setSystemTime(Date.now() + HOUR_MS);
  await asAdmin.mutation(
    api.deliveries.create,
    await deliveryArgs({ clientId: hotel, clientName: "", invoice: "F-1" }),
  );
  expect((await mine())[0].stops).toMatchObject([{ done: true, delivered: true }]);
});

test("someone who both delivers and visits has routes of either kind, as the office chose", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { asAdmin, asDriver, driverId, otherDriverId, memberId, client, deliveryArgs, arrivalArgs } =
    await setupVisits();
  await asAdmin.mutation(api.members.setRole, {
    memberId: await memberId(DRIVER_EMAIL),
    role: "driverSales",
  });
  const hotel = await client("HOTEL", HERE);
  const route = { driverId, stops: [{ clientId: hotel }], returnToBase: false };

  // Their role doesn't say which kind: the office has to (an old tab doesn't).
  await expect(asAdmin.mutation(api.routes.create, route)).rejects.toThrow("Elige el tipo de ruta");
  const deliveries = await asAdmin.mutation(api.routes.create, { ...route, kind: "deliveries" });
  vi.setSystemTime(Date.now() + HOUR_MS);
  const visits = await asAdmin.mutation(api.routes.create, { ...route, kind: "visits" });

  // Both are theirs, newest first, and each is ticked off by its own work.
  const mine = async () =>
    (await asDriver.query(api.routes.listMine, {})).map((r) => [r.kind, r.stops[0].done]);
  expect(await mine()).toEqual([
    ["visits", false],
    ["deliveries", false],
  ]);
  vi.setSystemTime(Date.now() + HOUR_MS);
  await asDriver.mutation(
    api.visits.record,
    arrivalArgs({ clientId: hotel, clientName: "HOTEL", type: "cliente_actual", arrivedAt: Date.now() }),
  );
  expect(await mine()).toEqual([
    ["visits", true],
    ["deliveries", false],
  ]);
  await asDriver.mutation(
    api.deliveries.create,
    await deliveryArgs({ clientId: hotel, clientName: "", invoice: "F-1" }),
  );
  expect(await mine()).toEqual([
    ["visits", true],
    ["deliveries", true],
  ]);

  // Editing a route keeps the kind it is sent with, and nothing sent is still asked.
  const kindOf = async (routeId: typeof visits) =>
    (await asAdmin.query(api.routes.listAdmin, {})).find((r) => r._id === routeId)!.kind;
  await asAdmin.mutation(api.routes.update, { ...route, routeId: deliveries, kind: "deliveries" });
  expect(await kindOf(deliveries)).toBe("deliveries");
  await expect(
    asAdmin.mutation(api.routes.update, { ...route, routeId: deliveries }),
  ).rejects.toThrow("Elige el tipo de ruta");

  // For anyone else the kind is what their role does, whatever is sent.
  await asAdmin.mutation(api.routes.update, {
    ...route,
    routeId: visits,
    driverId: otherDriverId,
    kind: "visits",
  });
  expect(await kindOf(visits)).toBe("deliveries");
  expect(await mine()).toEqual([["deliveries", true]]);
});
