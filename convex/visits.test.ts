// @vitest-environment edge-runtime
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import { DAY_MS, isoDate, shiftDays } from "./lib/dates";
import { ANY_TIME, HERE, setupVisits } from "./test.setup";

const NO_ACCESS = "no tiene acceso a las visitas";

test("salespeople register visits, each sees their own and the office sees them all", async () => {
  const { t, asAdmin, asOffice, asDriver, asSales, asOtherSales, asOutsider, visitArgs, arrivalArgs } =
    await setupVisits();

  await expect(t.mutation(api.visits.report, await visitArgs())).rejects.toThrow("No tienes acceso");
  await expect(asOutsider.mutation(api.visits.report, await visitArgs())).rejects.toThrow(
    "No tienes acceso",
  );
  await expect(asOutsider.mutation(api.visits.record, arrivalArgs())).rejects.toThrow("No tienes acceso");
  // Registering is the salespeople's; the drivers have nothing to do with visits.
  for (const who of [asAdmin, asOffice, asDriver]) {
    await expect(who.mutation(api.visits.report, await visitArgs())).rejects.toThrow(NO_ACCESS);
    await expect(who.mutation(api.visits.record, arrivalArgs())).rejects.toThrow(NO_ACCESS);
    await expect(who.mutation(api.visits.generateUploadUrl, {})).rejects.toThrow(NO_ACCESS);
    await expect(who.query(api.visits.listMine, {})).rejects.toThrow(NO_ACCESS);
    await expect(who.query(api.clients.listForVisits, {})).rejects.toThrow(NO_ACCESS);
  }

  const id = await asSales.mutation(api.visits.report, await visitArgs());
  expect(await asSales.mutation(api.visits.generateUploadUrl, {})).toEqual(expect.any(String));
  expect((await asSales.query(api.visits.listMine, {})).map((v) => v._id)).toEqual([id]);
  expect(await asOtherSales.query(api.visits.listMine, {})).toEqual([]);

  // Opening one: the office any of them, a salesperson only their own.
  expect(await asSales.query(api.visits.get, { id })).toMatchObject({ clientName: "HOTEL COZUMEL" });
  expect(await asOffice.query(api.visits.get, { id })).toMatchObject({ clientName: "HOTEL COZUMEL" });
  expect(await asOtherSales.query(api.visits.get, { id })).toBeNull();
  expect(await asSales.query(api.visits.get, { id: "nada" })).toBeNull();
  await expect(asDriver.query(api.visits.get, { id })).rejects.toThrow(NO_ACCESS);

  // The table and its filter are the office's.
  for (const who of [asSales, asDriver]) {
    await expect(who.query(api.visits.list, ANY_TIME)).rejects.toThrow(NO_ACCESS);
    await expect(who.query(api.users.listSalespeople, {})).rejects.toThrow(NO_ACCESS);
  }
  expect(await asOffice.query(api.visits.list, ANY_TIME)).toMatchObject([
    { _id: id, salespersonName: "Vendedora Uno", contactName: "Ana López", result: "cotizacion" },
  ]);
  expect(await asOffice.query(api.visits.list, { from: 0, to: 1 })).toEqual([]);
  expect((await asAdmin.query(api.users.listSalespeople, {})).map((s) => s.name)).toEqual([
    "Vendedor Dos",
    "Vendedora Uno",
  ]);
});

test("a salesperson doesn't register deliveries nor see what they need", async () => {
  const { asSales, deliveryArgs } = await setupVisits();
  const refused = "no registra entregas";

  await expect(asSales.mutation(api.deliveries.create, await deliveryArgs())).rejects.toThrow(refused);
  await expect(asSales.mutation(api.deliveries.generateUploadUrl, {})).rejects.toThrow(refused);
  await expect(asSales.query(api.deliveries.listMine, { since: 0 })).rejects.toThrow(refused);
  await expect(asSales.query(api.deliveries.findByInvoices, { numbers: ["F-1"] })).rejects.toThrow(refused);
  await expect(asSales.query(api.deliveries.findByInvoice, { invoiceNumber: "F-1" })).rejects.toThrow(refused);
  await expect(asSales.query(api.deliveries.get, { id: "nada" })).rejects.toThrow(refused);
  await expect(asSales.query(api.clients.list, {})).rejects.toThrow(refused);
  await expect(asSales.query(api.vehicles.list, {})).rejects.toThrow(refused);
  // They have their own routes, of visits (`routes.test.ts`).
  expect(await asSales.query(api.routes.listMine, {})).toEqual([]);
  await expect(asSales.query(api.deliveries.list, ANY_TIME)).rejects.toThrow("Solo el administrador");
});

test("a visit keeps who they saw, where and for how long", async () => {
  const { t, companyId, salesId, asSales, asAdmin, photo, visitArgs } = await setupVisits();
  const cardPhotoId = await photo();
  const args = await visitArgs({
    clientName: "  abarrotes   doña mari ",
    contact: { name: "  María   Pech ", role: " Dueña ", whatsapp: "(987) 123-4567" },
    cardPhotoId,
  });
  const id = await asSales.mutation(api.visits.report, args);

  const visit = (await t.run(async (ctx) => await ctx.db.get(id)))!;
  expect(visit).toMatchObject({
    companyId,
    clientName: "ABARROTES DOÑA MARI",
    type: "prospecto",
    salespersonId: salesId,
    salespersonName: "Vendedora Uno",
    arrivedAt: args.arrivedAt,
    leftAt: args.leftAt,
    reportedAt: args.reportedAt,
    location: HERE,
    storefrontPhotoId: args.storefrontPhotoId,
    cardPhotoId,
    // The number as WhatsApp wants it, with the company's country code.
    contact: { name: "María Pech", role: "Dueña", whatsapp: "529871234567" },
    result: "cotizacion",
    nextStep: "Enviar cotización",
    followUpOn: args.followUpOn,
  });

  const opened = (await asAdmin.query(api.visits.get, { id }))!;
  expect(opened.storefrontPhotoUrl).toEqual(expect.any(String));
  expect(opened.cardPhotoUrl).toEqual(expect.any(String));
  expect(opened.leftAt! - opened.arrivedAt).toBe(20 * 60_000);
  expect(opened).not.toHaveProperty("storefrontPhotoId");

  // Without a business card there is just no photo of it.
  const plain = await asSales.mutation(api.visits.report, await visitArgs());
  expect((await asAdmin.query(api.visits.get, { id: plain }))!.cardPhotoUrl).toBeNull();

  await expect(
    asSales.mutation(api.visits.report, await visitArgs({ clientName: " . " })),
  ).rejects.toThrow("Escribe el nombre del cliente");
  await t.run(async (ctx) => await ctx.storage.delete(cardPhotoId));
  await expect(
    asSales.mutation(api.visits.report, await visitArgs({ cardPhotoId })),
  ).rejects.toThrow("Una de las fotos no se subió");
});

test("a new name is a prospect until it is delivered to or it orders", async () => {
  const { companyId, asSales, asDriver, asAdmin, clientNamed, driverSees, visitArgs, deliveryArgs } =
    await setupVisits();

  // An existing client stays a client, and its delivery counters aren't touched.
  await asDriver.mutation(api.deliveries.create, await deliveryArgs({ clientName: "Restaurante" }));
  const before = await clientNamed("RESTAURANTE");
  await asSales.mutation(api.visits.report, await visitArgs({ clientId: before._id, clientName: "Restaurante" }));
  await asSales.mutation(api.visits.report, await visitArgs({ clientName: "restaurante" }));
  expect(await clientNamed("RESTAURANTE")).toEqual(before);

  await asSales.mutation(api.visits.report, await visitArgs({ clientName: "Hotel Nuevo" }));
  await asSales.mutation(api.visits.report, await visitArgs({ clientName: "Tienda Sol" }));
  const hotel = await clientNamed("HOTEL NUEVO");
  expect(hotel).toMatchObject({ companyId, prospect: true, deliveryCount: 0 });
  expect(hotel.location).toBeUndefined();
  expect(hotel.lastDeliveryAt).toBeUndefined();

  // Salespeople and the office see them; drivers don't.
  expect(await asSales.query(api.clients.listForVisits, {})).toMatchObject([
    { name: "HOTEL NUEVO", prospect: true, lastDeliveryAt: null },
    { name: "RESTAURANTE", prospect: false, lastDeliveryAt: before.lastDeliveryAt },
    { name: "TIENDA SOL", prospect: true },
  ]);
  expect((await asAdmin.query(api.clients.listAdmin, {})).map((c) => [c.name, c.prospect])).toEqual([
    ["HOTEL NUEVO", true],
    ["RESTAURANTE", false],
    ["TIENDA SOL", true],
  ]);
  expect(await driverSees()).toEqual(["RESTAURANTE"]);

  // It orders: the driver can now choose it for the delivery.
  await asSales.mutation(
    api.visits.report,
    await visitArgs({ clientId: hotel._id, clientName: "Hotel Nuevo", result: "pedido", orderAmount: 1800 }),
  );
  expect((await clientNamed("HOTEL NUEVO")).prospect).toBeUndefined();
  expect(await driverSees()).toEqual(["HOTEL NUEVO", "RESTAURANTE"]);

  // A delivery to a prospect (the driver typed its name) makes it a client too.
  await asDriver.mutation(api.deliveries.create, await deliveryArgs({ clientName: "tienda sol", invoice: "F-2" }));
  expect(await clientNamed("TIENDA SOL")).toMatchObject({ deliveryCount: 1, location: HERE });
  expect((await clientNamed("TIENDA SOL")).prospect).toBeUndefined();
  expect(await driverSees()).toEqual(["HOTEL NUEVO", "RESTAURANTE", "TIENDA SOL"]);
});

test("a retried upload is saved once, and only matched to the same salesperson's visit", async () => {
  const { t, asSales, asOtherSales, visitArgs } = await setupVisits();
  const args = await visitArgs({ clientRequestId: "phone-1" });

  const id = await asSales.mutation(api.visits.report, args);
  expect(await asSales.mutation(api.visits.report, args)).toBe(id);
  // Even if what the phone sends changed in between (it can't, but nothing is overwritten).
  expect(await asSales.mutation(api.visits.report, { ...args, result: "volver" })).toBe(id);
  expect((await t.run(async (ctx) => await ctx.db.get(id)))!.result).toBe("cotizacion");

  const other = await asOtherSales.mutation(api.visits.report, await visitArgs({ clientRequestId: "phone-1" }));
  expect(other).not.toBe(id);
  expect(await t.run(async (ctx) => await ctx.db.query("visits").collect())).toHaveLength(2);

  await expect(
    asSales.mutation(api.visits.report, await visitArgs({ clientRequestId: "" })),
  ).rejects.toThrow("no se guardó bien");
  await expect(
    asSales.mutation(api.visits.record, { clientRequestId: "", arrivedAt: Date.now() }),
  ).rejects.toThrow("no se guardó bien");
});

test("each result asks for its own data and keeps nothing else", async () => {
  const { t, asSales, visitArgs } = await setupVisits();
  const create = async (overrides: Parameters<typeof visitArgs>[0]) =>
    asSales.mutation(api.visits.report, await visitArgs(overrides));
  const saved = async (overrides: Parameters<typeof visitArgs>[0]) => {
    const id = await create(overrides);
    return (await t.run(async (ctx) => await ctx.db.get(id)))!;
  };
  const today = isoDate(Date.now(), "America/Cancun");

  await expect(create({ result: "pedido" })).rejects.toThrow("monto del pedido");
  await expect(create({ result: "pedido", orderAmount: -5 })).rejects.toThrow("monto del pedido");
  await expect(create({ result: "no_interesado" })).rejects.toThrow("por qué no le interesó");
  for (const result of ["pedido", "cotizacion", "muestra", "volver"] as const) {
    const base = { result, orderAmount: 100 };
    await expect(create({ ...base, nextStep: " " })).rejects.toThrow("próximo paso");
    await expect(create({ ...base, followUpOn: undefined })).rejects.toThrow("fecha de seguimiento");
    await expect(create({ ...base, followUpOn: shiftDays(today, -1) })).rejects.toThrow("anterior a la visita");
    await expect(create({ ...base, followUpOn: "mañana" })).rejects.toThrow("no es válida");
  }
  await expect(
    create({ contact: { name: "Ana", role: "Compras", whatsapp: "12345" } }),
  ).rejects.toThrow("WhatsApp no es válido");
  await expect(
    create({ contact: { name: "", role: "Compras", whatsapp: "9871234567" } }),
  ).rejects.toThrow("nombre de la persona");
  expect(await t.run(async (ctx) => await ctx.db.query("visits").collect())).toEqual([]);

  // What a phone may send along from an answer the salesperson changed is dropped.
  const extras = { orderAmount: 2500.5, rejectionReason: "precio" as const };
  const order = await saved({ ...extras, result: "pedido", followUpOn: today });
  expect(order).toMatchObject({ orderAmount: 2500.5, nextStep: "Enviar cotización", followUpOn: today });
  expect(order.rejectionReason).toBeUndefined();

  const sample = await saved({ ...extras, result: "muestra" });
  expect(sample.orderAmount).toBeUndefined();
  expect(sample.rejectionReason).toBeUndefined();

  // Not interested: nothing to follow up, so neither is asked for nor kept.
  const no = await saved({ ...extras, result: "no_interesado", nextStep: undefined, followUpOn: undefined });
  expect(no).toMatchObject({ result: "no_interesado", rejectionReason: "precio" });
  const noWithLeftovers = await saved({ ...extras, result: "no_interesado" });
  for (const visit of [no, noWithLeftovers]) {
    expect(visit.orderAmount).toBeUndefined();
    expect(visit.nextStep).toBeUndefined();
    expect(visit.followUpOn).toBeUndefined();
  }
});

test("arriving starts a visit the office sees at once, and leaving ends it", async () => {
  const { t, asSales, asOffice, arrivalArgs } = await setupVisits();
  const now = Date.now();
  const MIN = 60_000;
  const arrival = arrivalArgs({ arrivedAt: now - 30 * MIN });
  const row = async () => (await t.run(async (ctx) => await ctx.db.query("visits").collect()))[0];

  // They arrived; a position the phone didn't send doesn't stop it.
  const id = await asSales.mutation(api.visits.record, { ...arrival, location: undefined });
  expect(await asOffice.query(api.visits.list, ANY_TIME)).toEqual([
    expect.objectContaining({
      _id: id,
      salespersonName: "Vendedora Uno",
      arrivedAt: now - 30 * MIN,
      leftAt: null,
      departureMissed: false,
      discardedAt: null,
      reportedAt: null,
      // Who they're with is known from the start.
      clientName: "HOTEL COZUMEL",
      type: "prospecto",
      contactName: null,
      result: null,
    }),
  ]);
  expect(await asSales.query(api.visits.listMine, {})).toMatchObject([
    { _id: id, clientRequestId: arrival.clientRequestId, leftAt: null },
  ]);
  // Nothing of the report yet, and nothing breaks for lack of it.
  expect(await asOffice.query(api.visits.get, { id })).toMatchObject({
    location: null,
    leftLocation: null,
    storefrontPhotoUrl: null,
    cardPhotoUrl: null,
    contact: null,
    result: null,
  });

  // The position arrives a moment later; a second one never replaces it.
  expect(await asSales.mutation(api.visits.record, arrival)).toBe(id);
  await asSales.mutation(api.visits.record, { ...arrival, location: { lat: 1, lng: 1 } });
  expect((await row()).location).toEqual(HERE);

  // "Terminar visita": the time first, where from as soon as the phone knows.
  const left = { ...arrival, leftAt: now - 5 * MIN };
  await asSales.mutation(api.visits.record, left);
  expect((await row()).leftAt).toBe(now - 5 * MIN);
  expect((await row()).leftLocation).toBeUndefined();
  // A position that makes no sense is left out; the time stays.
  await asSales.mutation(api.visits.record, { ...left, leftLocation: { lat: 200, lng: 0 } });
  expect((await row()).leftLocation).toBeUndefined();
  const elsewhere = { lat: 20.6, lng: -86.9, accuracy: 12 };
  await asSales.mutation(api.visits.record, { ...left, leftLocation: elsewhere });
  expect(await row()).toMatchObject({ leftAt: now - 5 * MIN, leftLocation: elsewhere });
  expect(await asOffice.query(api.visits.get, { id })).toMatchObject({ leftLocation: elsewhere });

  // Said once, it stays: neither a later tap nor an older message from the
  // phone (it had no signal, they come in any order) changes it.
  await asSales.mutation(api.visits.record, { ...left, leftAt: now - MIN, leftLocation: HERE });
  await asSales.mutation(api.visits.record, arrival);
  await asSales.mutation(api.visits.record, { ...arrival, arrivedAt: now - 60 * MIN, departureMissed: true });
  expect(await row()).toMatchObject({
    arrivedAt: now - 30 * MIN,
    leftAt: now - 5 * MIN,
    leftLocation: elsewhere,
  });
  expect((await row()).departureMissed).toBeUndefined();
  expect(await t.run(async (ctx) => await ctx.db.query("visits").collect())).toHaveLength(1);
});

test("who they're visiting is said on arriving, and only the report makes a prospect of it", async () => {
  const { t, asSales, asDriver, asOffice, row, arrivalArgs, visitArgs, deliveryArgs } = await setupVisits();
  const clients = () => t.run(async (ctx) => await ctx.db.query("clients").collect());

  // A name typed on the phone is kept as the visit's client, without making one of it.
  const typed = arrivalArgs({ clientName: "  tienda   sol ", type: "prospecto" });
  const id = await asSales.mutation(api.visits.record, typed);
  expect(await asOffice.query(api.visits.list, ANY_TIME)).toMatchObject([
    { _id: id, clientName: "TIENDA SOL", type: "prospecto", leftAt: null, reportedAt: null },
  ]);
  expect((await row(id)).clientId).toBeUndefined();
  expect(await clients()).toEqual([]);

  // Said once, it stays; and discarding the visit leaves no prospect behind.
  await asSales.mutation(api.visits.record, { ...typed, clientName: "Otra", type: "cliente_actual" });
  await asSales.mutation(api.visits.record, { ...typed, discardedAt: Date.now() });
  expect(await row(id)).toMatchObject({ clientName: "TIENDA SOL", type: "prospecto" });
  expect(await clients()).toEqual([]);

  // One chosen from the list is linked, under the name the list has for it.
  await asDriver.mutation(api.deliveries.create, await deliveryArgs({ clientName: "Restaurante" }));
  const [restaurant] = await clients();
  const chosen = arrivalArgs({ clientId: restaurant._id, clientName: "restaurante viejo", type: "cliente_actual" });
  const chosenId = await asSales.mutation(api.visits.record, chosen);
  expect(await row(chosenId)).toMatchObject({
    clientId: restaurant._id,
    clientName: "RESTAURANTE",
    type: "cliente_actual",
  });

  // A phone that didn't say who (an older app): the visit is saved all the same,
  // and takes the first client it is then told.
  const silent = arrivalArgs({ clientName: undefined, type: undefined });
  const silentId = await asSales.mutation(api.visits.record, silent);
  expect((await row(silentId)).clientName).toBeUndefined();
  await asSales.mutation(api.visits.record, { ...silent, clientName: "Hotel Nuevo", type: "prospecto" });
  expect(await row(silentId)).toMatchObject({ clientName: "HOTEL NUEVO", type: "prospecto" });
  expect(await clients()).toHaveLength(1);

  // The report is what makes the new name a prospect, and links the visit to it.
  const report = await visitArgs({ ...silent, clientName: "Hotel Nuevo", type: "prospecto" });
  expect(await asSales.mutation(api.visits.report, report)).toBe(silentId);
  const hotel = (await clients()).find((c) => c.name === "HOTEL NUEVO")!;
  expect(hotel).toMatchObject({ prospect: true });
  expect(await row(silentId)).toMatchObject({ clientId: hotel._id, clientName: "HOTEL NUEVO" });
});

test("a visit that comes without its type gets the one its client had on arriving", async () => {
  const { asSales, asDriver, row, clientNamed, arrivalArgs, visitArgs, deliveryArgs } = await setupVisits();
  const longAgo = Date.now() - 91 * DAY_MS;

  await asDriver.mutation(api.deliveries.create, await deliveryArgs({ clientName: "Restaurante" }));
  await asDriver.mutation(
    api.deliveries.create,
    await deliveryArgs({ clientName: "Bar Viejo", invoice: "F-2", deliveredAt: longAgo }),
  );
  await asSales.mutation(api.visits.report, await visitArgs({ clientName: "Hotel Nuevo" }));
  const restaurant = await clientNamed("RESTAURANTE");

  // "Registrar visita" on a route stop, before the list of clients was on the
  // phone: it knows who, not what they are. It isn't taken for a prospect.
  const fromStop = async (name: string) => {
    const { _id, name: clientName } = await clientNamed(name);
    const id = await asSales.mutation(
      api.visits.record,
      arrivalArgs({ clientId: _id, clientName, type: undefined }),
    );
    return (await row(id)).type;
  };
  expect(await fromStop("RESTAURANTE")).toBe("cliente_actual");
  expect(await fromStop("BAR VIEJO")).toBe("cliente_inactivo");
  expect(await fromStop("HOTEL NUEVO")).toBe("prospecto");

  // What the phone says is kept as it is: it knew the client when they arrived.
  const said = await asSales.mutation(
    api.visits.record,
    arrivalArgs({ clientId: restaurant._id, clientName: "Restaurante", type: "cliente_inactivo" }),
  );
  expect((await row(said)).type).toBe("cliente_inactivo");

  // The report keeps the type of the arrival, even if it changes what the
  // client is: the prospect that orders was one when they got there.
  const hotel = await clientNamed("HOTEL NUEVO");
  const arrival = arrivalArgs({ clientId: hotel._id, clientName: "Hotel Nuevo", type: undefined });
  const visited = await asSales.mutation(api.visits.record, arrival);
  await asSales.mutation(
    api.visits.report,
    await visitArgs({ ...arrival, result: "pedido", orderAmount: 500 }),
  );
  expect(await row(visited)).toMatchObject({ type: "prospecto", result: "pedido" });
  expect((await clientNamed("HOTEL NUEVO")).prospect).toBeUndefined();

  // A visit that only says who in its report: the type is worked out then.
  const late = await asSales.mutation(
    api.visits.report,
    await visitArgs({ clientId: restaurant._id, clientName: "Restaurante", type: undefined }),
  );
  expect((await row(late)).type).toBe("cliente_actual");

  // A new name that orders right away: a prospect's visit, and a client the driver finds.
  const ordered = await asSales.mutation(
    api.visits.report,
    await visitArgs({ clientName: "Tienda Sol", type: undefined, result: "pedido", orderAmount: 900 }),
  );
  expect((await row(ordered)).type).toBe("prospecto");
  expect((await clientNamed("TIENDA SOL")).prospect).toBeUndefined();
  expect((await asDriver.query(api.clients.list, {})).map((c) => c.name)).toContain("TIENDA SOL");
});

test("the report is saved apart from the clock, in either order, and only once", async () => {
  const { asSales, row, visitArgs } = await setupVisits();

  // Still there: the report is filled in before leaving.
  const early = await visitArgs({ leftAt: undefined });
  const id = await asSales.mutation(api.visits.report, early);
  expect(await row(id)).toMatchObject({ result: "cotizacion", reportedAt: early.reportedAt });
  expect((await row(id)).leftAt).toBeUndefined();
  const leftAt = Date.now() - 1000;
  const { clientRequestId, arrivedAt, location } = early;
  await asSales.mutation(api.visits.record, { clientRequestId, arrivedAt, location, leftAt });
  expect(await row(id)).toMatchObject({ result: "cotizacion", leftAt });

  // They left and reported later: a report with something wrong is refused,
  // and the times they already sent are still there.
  const late = await visitArgs();
  const clock = { clientRequestId: late.clientRequestId, arrivedAt: late.arrivedAt, location: HERE, leftAt: late.leftAt };
  const lateId = await asSales.mutation(api.visits.record, clock);
  await expect(
    asSales.mutation(api.visits.report, { ...late, result: "pedido" }),
  ).rejects.toThrow("monto del pedido");
  expect(await row(lateId)).toMatchObject({ arrivedAt: late.arrivedAt, leftAt: late.leftAt });
  expect((await row(lateId)).reportedAt).toBeUndefined();
  expect(await asSales.mutation(api.visits.report, late)).toBe(lateId);
  expect(await row(lateId)).toMatchObject({ result: "cotizacion", leftAt: late.leftAt });

  // A position that makes no sense doesn't stop a report: it's just not kept.
  const lost = await asSales.mutation(api.visits.report, await visitArgs({ location: { lat: 91, lng: 0 } }));
  expect(await row(lost)).toMatchObject({ result: "cotizacion" });
  expect((await row(lost)).location).toBeUndefined();
});

test("arriving somewhere else ends the visit they never left, without a time", async () => {
  const { asSales, asOtherSales, row, arrivalArgs } = await setupVisits();
  const now = Date.now();
  const HOUR = 60 * 60_000;
  const arrive = (who: typeof asSales, hoursAgo: number, more: Partial<ReturnType<typeof arrivalArgs>> = {}) => {
    const args = arrivalArgs({ arrivedAt: now - hoursAgo * HOUR, ...more });
    return who.mutation(api.visits.record, args).then((id) => ({ id, args }));
  };

  // Visits that did end, a colleague's, and one they walked out of without "Terminar visita".
  const left = await arrive(asSales, 7, { leftAt: now - 6.5 * HOUR });
  const discarded = await arrive(asSales, 6, { discardedAt: now - 6 * HOUR });
  const colleague = await arrive(asOtherSales, 6);
  const forgotten = await arrive(asSales, 5);
  expect((await row(forgotten.id)).departureMissed).toBeUndefined();

  const next = await arrive(asSales, 1);
  expect((await row(forgotten.id)).departureMissed).toBe(true);
  expect((await row(forgotten.id)).leftAt).toBeUndefined();
  for (const other of [left, discarded, colleague, next]) {
    expect((await row(other.id)).departureMissed, other.args.clientRequestId).toBeUndefined();
  }

  // A visit from before that only now got signal doesn't end the one they're on…
  const older = await arrive(asSales, 8);
  expect((await row(next.id)).departureMissed).toBeUndefined();
  // …and is itself still open, until the phone says otherwise.
  await asSales.mutation(api.visits.record, { ...older.args, departureMissed: true });
  expect((await row(older.id)).departureMissed).toBe(true);

  // The "Terminar visita" they did tap was waiting on the phone: a real time beats not knowing.
  await asSales.mutation(api.visits.record, { ...forgotten.args, leftAt: now - 4.5 * HOUR });
  expect(await row(forgotten.id)).toMatchObject({ leftAt: now - 4.5 * HOUR });
  expect((await row(forgotten.id)).departureMissed).toBeUndefined();
});

test("a discarded visit stays on record, with nothing to report", async () => {
  const { t, asSales, asOffice, arrivalArgs, visitArgs } = await setupVisits();
  const now = Date.now();
  // Discarded before the phone found where it was.
  const args = arrivalArgs({ location: undefined, discardedAt: now - 60_000 });
  const id = await asSales.mutation(api.visits.record, args);
  const row = async () => (await t.run(async (ctx) => await ctx.db.get(id)))!;
  expect(await asOffice.query(api.visits.list, ANY_TIME)).toMatchObject([
    { _id: id, discardedAt: now - 60_000, result: null },
  ]);

  // It can't be taken back, and a report for it is dropped without a fuss.
  await asSales.mutation(api.visits.record, { ...args, discardedAt: undefined });
  await asSales.mutation(api.visits.record, { ...args, discardedAt: now });
  expect((await row()).discardedAt).toBe(now - 60_000);
  const report = await visitArgs({ clientRequestId: args.clientRequestId, arrivedAt: args.arrivedAt });
  expect(await asSales.mutation(api.visits.report, report)).toBe(id);
  expect((await row()).reportedAt).toBeUndefined();
  expect((await row()).result).toBeUndefined();
  expect(await t.run(async (ctx) => await ctx.db.query("clients").collect())).toEqual([]);
});

test("a visit never ends in the future nor before it started", async () => {
  const { t, asSales, visitArgs } = await setupVisits();
  const saved = async (overrides: Parameters<typeof visitArgs>[0]) => {
    const id = await asSales.mutation(api.visits.report, await visitArgs(overrides));
    return (await t.run(async (ctx) => await ctx.db.get(id)))!;
  };
  const now = Date.now();
  const HOUR = 60 * 60_000;

  // Saved without signal and uploaded two days later: the times are the phone's.
  const old = await saved({ arrivedAt: now - 50 * HOUR, leftAt: now - 49 * HOUR });
  expect(old.leftAt! - old.arrivedAt).toBe(HOUR);
  expect(old._creationTime - old.arrivedAt).toBeGreaterThan(49 * HOUR);

  // The phone's clock is ahead: the visit ends now at the latest.
  const ahead = await saved({ arrivedAt: now - HOUR, leftAt: now + 5 * HOUR });
  expect(ahead.arrivedAt).toBe(now - HOUR);
  expect(ahead.leftAt).toBeGreaterThanOrEqual(now);
  expect(ahead.leftAt).toBeLessThan(now + HOUR);

  // Wholly in the future, or the clock changed during the visit: no duration, but saved.
  const future = await saved({ arrivedAt: now + 2 * HOUR, leftAt: now + 3 * HOUR });
  expect(future.arrivedAt).toBe(future.leftAt);
  expect(future.arrivedAt).toBeLessThan(now + HOUR);
  // The arrival was said first, so it's the departure that gives way.
  const reversed = await saved({ arrivedAt: now - HOUR, leftAt: now - 2 * HOUR });
  expect(reversed).toMatchObject({ arrivedAt: now - HOUR, leftAt: now - HOUR });
  // Nor was the report saved before arriving, or after now.
  expect(reversed.reportedAt).toBeGreaterThanOrEqual(now - HOUR);
  expect((await saved({ reportedAt: now + 5 * HOUR })).reportedAt).toBeLessThan(now + HOUR);

  // The follow-up is checked against the day of the visit, not of the upload.
  const visitDay = isoDate(now - 50 * HOUR, "America/Cancun");
  expect((await saved({ arrivedAt: now - 50 * HOUR, leftAt: now - 49 * HOUR, followUpOn: visitDay })).followUpOn).toBe(
    visitDay,
  );
});

test("the office can list one client's visits alone, and only it learns which client a visit is of", async () => {
  const { t, asAdmin, asSales, visitArgs } = await setupVisits();
  const hotelVisit = await asSales.mutation(api.visits.report, await visitArgs());
  await asSales.mutation(api.visits.report, await visitArgs({ clientName: "Hotel Cozumel Palace" }));
  const { clientId, arrivedAt } = (await t.run(async (ctx) => await ctx.db.get(hotelVisit)))!;

  // By the client itself, not by its name: "Hotel Cozumel Palace" isn't it.
  expect(await asAdmin.query(api.visits.list, { ...ANY_TIME, clientId })).toMatchObject([
    { _id: hotelVisit, clientId },
  ]);
  expect(await asAdmin.query(api.visits.list, ANY_TIME)).toHaveLength(2);

  // Still within the dates asked for.
  expect(await asAdmin.query(api.visits.list, { from: 0, to: arrivedAt, clientId })).toEqual([]);
  // The id comes from a URL: anything that isn't a client has no visits.
  expect(await asAdmin.query(api.visits.list, { ...ANY_TIME, clientId: "no-es-un-id" })).toEqual([]);
  expect(await asAdmin.query(api.visits.list, { ...ANY_TIME, clientId: hotelVisit })).toEqual([]);

  // The client's page is the office's: a salesperson's phone gets no id to open it with.
  expect((await asAdmin.query(api.visits.get, { id: hotelVisit }))!.clientId).toBe(clientId);
  expect((await asSales.query(api.visits.get, { id: hotelVisit }))!.clientId).toBeNull();
  expect(Object.keys((await asSales.query(api.visits.listMine, {}))[0])).not.toContain("clientId");
});
