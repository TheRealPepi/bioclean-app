// @vitest-environment edge-runtime
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { FAR, HERE, setup, setupVisits } from "./test.setup";

test("the same client typed with different accents, case or spacing is one client", async () => {
  const { t, asDriver, deliveryArgs } = await setup();

  for (const [invoice, clientName] of [
    ["F-1", "Hotel Cozumél"],
    ["F-2", "  hotel   cozumel "],
  ]) {
    await asDriver.mutation(api.deliveries.create, await deliveryArgs({ invoice, clientName }));
  }

  const clients = await t.run(async (ctx) => await ctx.db.query("clients").collect());
  expect(clients).toHaveLength(1);
  expect(clients[0]).toMatchObject({ name: "HOTEL COZUMÉL", deliveryCount: 2 });
});

test("renaming a client renames its deliveries, and can't create a duplicate", async () => {
  const { t, asAdmin, asDriver, deliveryArgs } = await setup();
  await asDriver.mutation(api.deliveries.create, await deliveryArgs({ invoice: "F-1" }));
  const deliveryId = await asDriver.mutation(
    api.deliveries.create,
    await deliveryArgs({ invoice: "F-2", clientName: "Restaurante" }),
  );
  const { clientId } = (await t.run(async (ctx) => await ctx.db.get(deliveryId)))!;

  await expect(
    asAdmin.mutation(api.clients.rename, { clientId, name: "hotel cozumél" }),
  ).rejects.toThrow("Ya existe el cliente");
  await expect(asAdmin.mutation(api.clients.rename, { clientId, name: " . " })).rejects.toThrow(
    "no puede estar vacío",
  );

  await asAdmin.mutation(api.clients.rename, { clientId, name: "Restaurante la Choza" });
  const { client, delivery } = await t.run(async (ctx) => ({
    client: (await ctx.db.get(clientId))!,
    delivery: (await ctx.db.get(deliveryId))!,
  }));
  expect(client).toMatchObject({ name: "RESTAURANTE LA CHOZA", normalizedName: "RESTAURANTE LA CHOZA" });
  expect(delivery.clientName).toBe("RESTAURANTE LA CHOZA");
});

test("merging two clients keeps everything from both under the one that stays", async () => {
  const { t, companyId, asAdmin, asDriver, driverId, deliveryArgs } = await setup();

  // The duplicate has a delivery, a saved location and reminder settings.
  const deliveryId = await asDriver.mutation(
    api.deliveries.create,
    await deliveryArgs({ clientName: "Hotel Cozumel SA" }),
  );
  const fromId = (await t.run(async (ctx) => await ctx.db.get(deliveryId)))!.clientId;
  await asAdmin.mutation(api.clients.updateBilling, {
    clientId: fromId,
    email: "pagos@hotel.mx",
    whatsapp: "",
    creditDays: 30,
    notifyBy: "email",
  });

  // The one that stays has nothing yet, and there's an unrelated third client.
  const { intoId, otherId, routeWithFrom, routeWithBoth } = await t.run(async (ctx) => {
    const client = (name: string, location?: typeof HERE) =>
      ctx.db.insert("clients", { companyId, name, normalizedName: name, deliveryCount: 0, location });
    const intoId = await client("HOTEL COZUMEL");
    const otherId = await client("RESTAURANTE", FAR);
    const stop = (clientId: typeof intoId, clientName: string) => ({
      clientId,
      clientName,
      location: HERE,
    });
    const route = (stops: ReturnType<typeof stop>[]) =>
      ctx.db.insert("routes", {
        companyId,
        driverId,
        driverName: "Chofer Uno",
        stops,
        returnToBase: false,
        expiresAt: Date.now() + 1000,
      });
    return {
      intoId,
      otherId,
      routeWithFrom: await route([
        stop(fromId, "HOTEL COZUMEL SA"),
        stop(otherId, "RESTAURANTE"),
      ]),
      routeWithBoth: await route([
        stop(fromId, "HOTEL COZUMEL SA"),
        stop(intoId, "HOTEL COZUMEL"),
        stop(otherId, "RESTAURANTE"),
      ]),
    };
  });

  await expect(asAdmin.mutation(api.clients.merge, { fromId, intoId: fromId })).rejects.toThrow(
    "Elige un cliente distinto",
  );
  await asAdmin.mutation(api.clients.merge, { fromId, intoId });

  const after = await t.run(async (ctx) => ({
    from: await ctx.db.get(fromId),
    into: (await ctx.db.get(intoId))!,
    delivery: (await ctx.db.get(deliveryId))!,
    routeWithFrom: (await ctx.db.get(routeWithFrom))!,
    routeWithBoth: (await ctx.db.get(routeWithBoth))!,
  }));
  expect(after.from).toBeNull();
  expect(after.into).toMatchObject({
    deliveryCount: 1,
    lastDeliveryAt: after.delivery.deliveredAt,
    location: HERE,
    email: "pagos@hotel.mx",
    creditDays: 30,
    notifyBy: "email",
  });
  expect(after.delivery).toMatchObject({ clientId: intoId, clientName: "HOTEL COZUMEL" });
  // Routes keep the stop, now for the client that stays...
  expect(after.routeWithFrom.stops.map((s) => [s.clientId, s.clientName])).toEqual([
    [intoId, "HOTEL COZUMEL"],
    [otherId, "RESTAURANTE"],
  ]);
  // ...unless that client was already a stop: a route never has a client twice.
  expect(after.routeWithBoth.stops.map((s) => s.clientId)).toEqual([intoId, otherId]);
});

test("reminder settings are checked before they're saved", async () => {
  const { t, asAdmin, asDriver, deliveryArgs } = await setup();
  const deliveryId = await asDriver.mutation(api.deliveries.create, await deliveryArgs());
  const { clientId } = (await t.run(async (ctx) => await ctx.db.get(deliveryId)))!;
  const valid = {
    clientId,
    email: " Pagos@Hotel.mx ",
    whatsapp: "987 123 4567",
    creditDays: 30,
    notifyBy: "ambos" as const,
  };
  const save = (changes: Partial<Omit<typeof valid, "creditDays">> & { creditDays?: number | null }) =>
    asAdmin.mutation(api.clients.updateBilling, { ...valid, ...changes });

  await expect(save({ email: "pagos@hotel" })).rejects.toThrow("El correo no es válido");
  await expect(save({ whatsapp: "12345" })).rejects.toThrow("WhatsApp no es válido");
  await expect(save({ creditDays: 0 })).rejects.toThrow("entre 1 y 365");
  await expect(save({ creditDays: 1.5 })).rejects.toThrow("entre 1 y 365");
  // A channel can't be chosen without the data to use it.
  await expect(save({ email: "" })).rejects.toThrow("Escribe el correo");
  await expect(save({ whatsapp: "" })).rejects.toThrow("Escribe el WhatsApp");
  await expect(save({ creditDays: null })).rejects.toThrow("Escribe los días de crédito");

  await save({});
  expect(await t.run(async (ctx) => await ctx.db.get(clientId))).toMatchObject({
    email: "pagos@hotel.mx",
    whatsapp: "529871234567",
    creditDays: 30,
    notifyBy: "ambos",
  });

  // Drivers keep the client list on their phones: it never has billing data.
  const [forDriver] = await asDriver.query(api.clients.list, {});
  expect(Object.keys(forDriver).sort()).toEqual([
    "_id",
    "deliveryCount",
    "lastDeliveryAt",
    "location",
    "name",
  ]);
  await expect(asDriver.query(api.clients.listAdmin, {})).rejects.toThrow("Solo el administrador");
});

test("renaming or merging a client carries its visits, and a prospect merged into a client is one", async () => {
  const { t, asAdmin, asDriver, asSales, row, visitArgs, deliveryArgs } = await setupVisits();
  const visitOf = async (clientName: string) => {
    const id = await asSales.mutation(api.visits.report, await visitArgs({ clientName }));
    const visit = (await t.run(async (ctx) => await ctx.db.get(id)))!;
    // A visit with its report always has its client.
    return { ...visit, clientId: visit.clientId! };
  };

  const first = await visitOf("Hotel Nuevo");
  await asAdmin.mutation(api.clients.rename, { clientId: first.clientId, name: "Hotel Nuevo Centro" });
  expect((await row(first._id)).clientName).toBe("HOTEL NUEVO CENTRO");

  // Two prospects that are the same place stay a prospect.
  const second = await visitOf("Hotel Nvo Centro");
  await asAdmin.mutation(api.clients.merge, { fromId: second.clientId, intoId: first.clientId });
  expect(await row(second._id)).toMatchObject({ clientId: first.clientId, clientName: "HOTEL NUEVO CENTRO" });
  expect(await t.run(async (ctx) => await ctx.db.get(second.clientId))).toBeNull();
  expect((await row(first.clientId)).prospect).toBe(true);

  // Merged with a client the drivers already deliver to (either way round), it's a client.
  const deliveryId = await asDriver.mutation(
    api.deliveries.create,
    await deliveryArgs({ clientName: "Hotel Centro" }),
  );
  const clientId = (await t.run(async (ctx) => await ctx.db.get(deliveryId)))!.clientId;
  await asAdmin.mutation(api.clients.merge, { fromId: clientId, intoId: first.clientId });
  expect(await row(first.clientId)).toMatchObject({ name: "HOTEL NUEVO CENTRO", deliveryCount: 1 });
  expect((await row(first.clientId)).prospect).toBeUndefined();
  expect((await asDriver.query(api.clients.list, {})).map((c) => c.name)).toEqual(["HOTEL NUEVO CENTRO"]);

  const third = await visitOf("Tienda Sol");
  await asAdmin.mutation(api.clients.merge, { fromId: third.clientId, intoId: first.clientId });
  expect((await row(first.clientId)).prospect).toBeUndefined();
  expect(await row(third._id)).toMatchObject({ clientId: first.clientId, clientName: "HOTEL NUEVO CENTRO" });
});

test("a client's page has its latest deliveries and visits, who the salespeople spoke with and what is pending", async () => {
  const { t, asAdmin, asDriver, asSales, visitArgs, arrivalArgs, deliveryArgs } = await setupVisits();
  const now = Date.now();
  const HOUR = 60 * 60_000;

  // Twelve deliveries, an hour apart: the page lists the ten newest.
  let deliveryId = "" as Id<"deliveries">;
  for (let i = 12; i >= 1; i--) {
    deliveryId = await asDriver.mutation(
      api.deliveries.create,
      await deliveryArgs({ invoice: `F-${i}`, deliveredAt: now - i * HOUR }),
    );
  }
  const { clientId } = (await t.run(async (ctx) => await ctx.db.get(deliveryId)))!;

  // Ana twice (the same WhatsApp, written differently), then Luis; the last
  // report is the one whose follow-up is pending.
  const visit = (hoursAgo: number, overrides: Parameters<typeof visitArgs>[0]) =>
    visitArgs({ clientId, arrivedAt: now - hoursAgo * HOUR, leftAt: now - hoursAgo * HOUR + 60_000, ...overrides });
  await asSales.mutation(api.visits.report, await visit(30, {}));
  await asSales.mutation(
    api.visits.report,
    await visit(20, { contact: { name: "Ana Lopez", role: "Gerente", whatsapp: "+52 987 123 4567" } }),
  );
  const lastReport = await asSales.mutation(
    api.visits.report,
    await visit(10, {
      contact: { name: "Luis Pech", role: "Dueño", whatsapp: "987 765 4321" },
      nextStep: "Llamar",
    }),
  );
  // Still there: it counts, though it has no report. And one they cancelled, which doesn't.
  const openVisit = await asSales.mutation(
    api.visits.record,
    arrivalArgs({ clientId, arrivedAt: now - 2 * HOUR }),
  );
  await asSales.mutation(
    api.visits.record,
    arrivalArgs({ clientId, arrivedAt: now - HOUR, discardedAt: now - HOUR + 60_000 }),
  );

  const page = (await asAdmin.query(api.clients.get, { id: clientId }))!;
  expect(page.client).toMatchObject({ _id: clientId, name: "HOTEL COZUMEL", deliveryCount: 12, prospect: false });
  expect(page.deliveries.map((d) => d.invoiceNumber)).toEqual(
    ["F-1", "F-2", "F-3", "F-4", "F-5", "F-6", "F-7", "F-8", "F-9", "F-10"],
  );
  expect(page.deliveries.every((d) => d.clientId === clientId)).toBe(true);
  expect(page.firstDeliveryAt).toBe(now - 12 * HOUR);

  expect(page.visitCount).toBe(4);
  expect(page.visits[0]._id).toBe(openVisit);
  expect(page.lastVisitAt).toBe(now - 2 * HOUR);
  expect(page.firstVisitAt).toBe(now - 30 * HOUR);
  expect(page.contacts.map((c) => [c.name, c.role, c.whatsapp])).toEqual([
    ["Luis Pech", "Dueño", "529877654321"],
    ["Ana Lopez", "Gerente", "529871234567"],
  ]);
  expect(page.nextFollowUp).toMatchObject({ visitId: lastReport, nextStep: "Llamar" });

  // A later report with nothing to follow up ends what was pending.
  await asSales.mutation(
    api.visits.report,
    await visit(1.5, {
      result: "no_interesado",
      rejectionReason: "precio",
      nextStep: undefined,
      followUpOn: undefined,
    }),
  );
  expect((await asAdmin.query(api.clients.get, { id: clientId }))!.nextFollowUp).toBeNull();

  // Only for the office, and an id from a URL that isn't a client is nobody.
  await expect(asDriver.query(api.clients.get, { id: clientId })).rejects.toThrow("Solo el administrador");
  await expect(asSales.query(api.clients.get, { id: clientId })).rejects.toThrow("Solo el administrador");
  expect(await asAdmin.query(api.clients.get, { id: "no-es-un-id" })).toBeNull();
  expect(await asAdmin.query(api.clients.get, { id: deliveryId })).toBeNull();
});

test("the list knows when each client was last visited, and a merge keeps the latest of both", async () => {
  const { t, asAdmin, asDriver, asSales, visitArgs, arrivalArgs } = await setupVisits();
  const now = Date.now();
  const HOUR = 60 * 60_000;
  const clientOf = async (visitId: Id<"visits">) =>
    (await t.run(async (ctx) => await ctx.db.get(visitId)))!.clientId!;
  const reported = async (clientName: string, hoursAgo: number) =>
    clientOf(
      await asSales.mutation(
        api.visits.report,
        await visitArgs({ clientName, arrivedAt: now - hoursAgo * HOUR, leftAt: now - hoursAgo * HOUR + 60_000 }),
      ),
    );

  const hotelId = await reported("Hotel Nuevo", 50);
  const shopId = await reported("Tienda Sol", 5);
  // A visit they cancelled afterwards isn't the client's last one.
  await asSales.mutation(
    api.visits.record,
    arrivalArgs({ clientId: hotelId, arrivedAt: now - HOUR, discardedAt: now - HOUR + 60_000 }),
  );

  const lastVisits = async () =>
    Object.fromEntries((await asAdmin.query(api.clients.lastVisits, {})).map((v) => [v.clientId, v.lastVisitAt]));
  expect(await lastVisits()).toEqual({ [hotelId]: now - 50 * HOUR, [shopId]: now - 5 * HOUR });

  await asAdmin.mutation(api.clients.merge, { fromId: shopId, intoId: hotelId });
  expect(await lastVisits()).toEqual({ [hotelId]: now - 5 * HOUR });

  await expect(asDriver.query(api.clients.lastVisits, {})).rejects.toThrow("Solo el administrador");
});

test("the office keeps a client's contact, phone, address and notes, and a merge doesn't lose them", async () => {
  const { t, asAdmin, asDriver, deliveryArgs } = await setup();
  const clientOf = async (clientName: string, invoice: string) => {
    const id = await asDriver.mutation(api.deliveries.create, await deliveryArgs({ clientName, invoice }));
    return (await t.run(async (ctx) => await ctx.db.get(id)))!.clientId;
  };
  const clientId = await clientOf("Hotel Cozumel", "F-1");
  const valid = {
    clientId,
    contactName: "  Ana   López ",
    phone: "987 123 4567",
    address: " Av. Rafael E. Melgar  100, Centro ",
    notes: " Recibe de 9 a 2.\nTocar el timbre. ",
  };
  const save = (changes: Partial<typeof valid>) =>
    asAdmin.mutation(api.clients.updateDetails, { ...valid, ...changes });

  await expect(save({ phone: "12345" })).rejects.toThrow("El teléfono no es válido");
  await expect(save({ contactName: "A".repeat(81) })).rejects.toThrow("demasiado largo");
  await expect(save({ address: "A".repeat(201) })).rejects.toThrow("demasiado larga");
  await expect(save({ notes: "A".repeat(1001) })).rejects.toThrow("demasiado largas");
  await expect(asDriver.mutation(api.clients.updateDetails, valid)).rejects.toThrow("Solo el administrador");

  await save({});
  const details = {
    contactName: "Ana López",
    phone: "529871234567",
    address: "Av. Rafael E. Melgar 100, Centro",
    // Notes keep their line breaks.
    notes: "Recibe de 9 a 2.\nTocar el timbre.",
  };
  expect((await asAdmin.query(api.clients.get, { id: clientId }))!.client).toMatchObject(details);
  expect((await asAdmin.query(api.clients.listAdmin, {}))[0]).toMatchObject(details);

  // Merged into a client that only has notes: those stay, the rest comes along.
  const intoId = await clientOf("Hotel Cozumel SA", "F-2");
  await asAdmin.mutation(api.clients.updateDetails, {
    clientId: intoId,
    contactName: "",
    phone: "",
    address: "",
    notes: "Paga los viernes.",
  });
  await asAdmin.mutation(api.clients.merge, { fromId: clientId, intoId });
  expect(await t.run(async (ctx) => await ctx.db.get(intoId))).toMatchObject({
    ...details,
    notes: "Paga los viernes.",
  });

  // An empty field is cleared.
  await asAdmin.mutation(api.clients.updateDetails, {
    clientId: intoId,
    contactName: " ",
    phone: "",
    address: "",
    notes: "",
  });
  const cleared = (await t.run(async (ctx) => await ctx.db.get(intoId)))!;
  expect([cleared.contactName, cleared.phone, cleared.address, cleared.notes]).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
  ]);

  // None of it reaches the drivers' phones.
  expect(Object.keys((await asDriver.query(api.clients.list, {}))[0]).sort()).toEqual([
    "_id",
    "deliveryCount",
    "lastDeliveryAt",
    "location",
    "name",
  ]);
});

test("the office can say a prospect is already a client, and back only until it is delivered to", async () => {
  const { t, asAdmin, asDriver, asSales, driverSees, visitArgs, deliveryArgs } = await setupVisits();
  const visitId = await asSales.mutation(api.visits.report, await visitArgs({ clientName: "Hotel Nuevo" }));
  const clientId = (await t.run(async (ctx) => await ctx.db.get(visitId)))!.clientId!;
  const isProspect = async () => (await asAdmin.query(api.clients.get, { id: clientId }))!.client.prospect;

  expect(await isProspect()).toBe(true);
  expect(await driverSees()).toEqual([]);

  await expect(
    asSales.mutation(api.clients.setProspect, { clientId, prospect: false }),
  ).rejects.toThrow("Solo el administrador");
  await asAdmin.mutation(api.clients.setProspect, { clientId, prospect: false });
  expect(await isProspect()).toBe(false);
  expect(await driverSees()).toEqual(["HOTEL NUEVO"]);

  // Nothing was delivered yet: it can go back.
  await asAdmin.mutation(api.clients.setProspect, { clientId, prospect: true });
  expect(await isProspect()).toBe(true);
  expect(await driverSees()).toEqual([]);

  await asAdmin.mutation(api.clients.setProspect, { clientId, prospect: false });
  await asDriver.mutation(api.deliveries.create, await deliveryArgs({ clientId, clientName: "Hotel Nuevo" }));
  await expect(
    asAdmin.mutation(api.clients.setProspect, { clientId, prospect: true }),
  ).rejects.toThrow("no puede volver a ser prospecto");
});

test("a salesperson picks from the clients, but the office's pages of them are not theirs", async () => {
  const { asAdmin, asSales, row, client, visitArgs } = await setupVisits();
  const visitId = await asSales.mutation(api.visits.report, await visitArgs({ clientName: "Hotel Nuevo" }));
  const clientId = (await row(visitId)).clientId!;
  const otherId = await client("RESTAURANTE", HERE);
  const before = await row(clientId);

  const refused = "Solo el administrador";
  await expect(asSales.query(api.clients.listAdmin, {})).rejects.toThrow(refused);
  await expect(asSales.query(api.clients.lastVisits, {})).rejects.toThrow(refused);
  await expect(asSales.query(api.clients.get, { id: clientId })).rejects.toThrow(refused);
  const changes = [
    asSales.mutation(api.clients.rename, { clientId, name: "Hotel Suyo" }),
    asSales.mutation(api.clients.updateDetails, {
      clientId,
      contactName: "Ana López",
      phone: "",
      address: "",
      notes: "",
    }),
    asSales.mutation(api.clients.updateBilling, {
      clientId,
      email: "",
      whatsapp: "",
      creditDays: null,
      notifyBy: null,
    }),
    asSales.mutation(api.clients.setProspect, { clientId, prospect: false }),
    asSales.mutation(api.clients.merge, { fromId: clientId, intoId: otherId }),
    asSales.mutation(api.clients.setLocation, { clientId, location: FAR }),
    asSales.mutation(api.clients.clearLocation, { clientId: otherId }),
  ];
  for (const change of changes) await expect(change).rejects.toThrow(refused);
  // Nor the list a driver picks from, which leaves the prospects out.
  await expect(asSales.query(api.clients.list, {})).rejects.toThrow("no registra entregas");

  // Nothing changed.
  expect(await row(clientId)).toEqual(before);
  expect((await row(otherId)).location).toEqual(HERE);

  // What they do get: who they can visit, clients and prospects alike, with
  // what the type of a visit follows from and nothing about payments.
  expect(await asSales.query(api.clients.listForVisits, {})).toEqual([
    { _id: clientId, name: "HOTEL NUEVO", prospect: true, lastDeliveryAt: null },
    { _id: otherId, name: "RESTAURANTE", prospect: false, lastDeliveryAt: null },
  ]);
  // And it is theirs alone.
  await expect(asAdmin.query(api.clients.listForVisits, {})).rejects.toThrow("no tiene acceso a las visitas");
});
