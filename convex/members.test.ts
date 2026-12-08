// @vitest-environment edge-runtime
import { expect, test } from "vitest";
import { api, internal } from "./_generated/api";
import {
  ADMIN_EMAIL,
  DRIVER_EMAIL,
  OFFICE_EMAIL,
  OTHER_DRIVER_EMAIL,
  OTHER_SALES_EMAIL,
  OWNER_EMAIL,
  RIVAL_DRIVER_EMAIL,
  SALES_EMAIL,
  setup,
  setupVisits,
} from "./test.setup";

test("an admin gives an email a role, and the person gets in when they sign in with it", async () => {
  const { asAdmin, signIn } = await setup();

  await expect(
    asAdmin.mutation(api.members.add, { email: "nuevo@example", role: "driver" }),
  ).rejects.toThrow("El correo no es válido");
  await asAdmin.mutation(api.members.add, { email: "  Nuevo@Example.com ", role: "driver" });

  // Until then they show as pending, here and in the office's driver list.
  const pending = (await asAdmin.query(api.members.list, {})).find(
    (m) => m.email === "nuevo@example.com",
  );
  expect(pending).toMatchObject({ role: "driver", name: null, image: null, isMe: false });
  expect((await asAdmin.query(api.users.listDrivers, {})).pendingEmails).toEqual([
    "nuevo@example.com",
  ]);

  const asNew = await signIn("Nuevo Chofer", "nuevo@example.com");
  expect(await asNew.query(api.users.me)).toMatchObject({
    memberRole: "driver",
    company: { name: "Bioclean Green Cozumel" },
  });
  expect(await asNew.query(api.clients.list, {})).toEqual([]);
  expect((await asAdmin.query(api.members.list, {})).map((m) => [m.email, m.role, m.name])).toEqual([
    [OWNER_EMAIL, "owner", "Dueña"],
    [ADMIN_EMAIL, "admin", "Oficina"],
    [OFFICE_EMAIL, "office", "Auxiliar"],
    [DRIVER_EMAIL, "driver", "Chofer Uno"],
    [OTHER_DRIVER_EMAIL, "driver", "Chofer Dos"],
    ["nuevo@example.com", "driver", "Nuevo Chofer"],
  ]);
  expect((await asAdmin.query(api.users.listDrivers, {})).pendingEmails).toEqual([]);
});

test("an email is in one company only", async () => {
  const { asAdmin, asRivalAdmin } = await setup();
  const add = (email: string) => asAdmin.mutation(api.members.add, { email, role: "office" });

  await expect(add(DRIVER_EMAIL.toUpperCase())).rejects.toThrow("ya es usuario de tu empresa");
  await expect(add(RIVAL_DRIVER_EMAIL)).rejects.toThrow("ya pertenece a otra empresa");

  // Once the other company lets them go, they can be added.
  const rival = (await asRivalAdmin.query(api.members.list, {})).find(
    (m) => m.email === RIVAL_DRIVER_EMAIL,
  )!;
  await asRivalAdmin.mutation(api.members.remove, { memberId: rival._id });
  await add(RIVAL_DRIVER_EMAIL);
});

test("the owner can't be changed or removed, and nobody changes their own access", async () => {
  const { t, companyId, asOwner, asAdmin, memberId } = await setup();
  const owner = await memberId(OWNER_EMAIL);
  const admin = await memberId(ADMIN_EMAIL);
  const office = await memberId(OFFICE_EMAIL);

  await expect(
    asAdmin.mutation(api.members.add, { email: "otra@example.com", role: "owner" }),
  ).rejects.toThrow("solo tiene un dueño");
  await expect(
    asAdmin.mutation(api.members.setRole, { memberId: office, role: "owner" }),
  ).rejects.toThrow("solo tiene un dueño");
  await expect(
    asAdmin.mutation(api.members.setRole, { memberId: owner, role: "driver" }),
  ).rejects.toThrow("dueño de la empresa no se puede");
  await expect(asAdmin.mutation(api.members.remove, { memberId: owner })).rejects.toThrow(
    "dueño de la empresa no se puede",
  );
  // Not even the owner: a company always has one.
  await expect(asOwner.mutation(api.members.remove, { memberId: owner })).rejects.toThrow(
    "dueño de la empresa no se puede",
  );

  await expect(
    asAdmin.mutation(api.members.setRole, { memberId: admin, role: "office" }),
  ).rejects.toThrow("tu propio acceso");
  await expect(asAdmin.mutation(api.members.remove, { memberId: admin })).rejects.toThrow(
    "tu propio acceso",
  );

  // Whoever runs the deployment can hand the company to another of its users.
  await expect(
    t.mutation(internal.members.transferOwnership, { companyId, email: RIVAL_DRIVER_EMAIL }),
  ).rejects.toThrow("no es usuario de esa empresa");
  await t.mutation(internal.members.transferOwnership, { companyId, email: ADMIN_EMAIL });
  expect(
    (await asAdmin.query(api.members.list, {})).slice(0, 2).map((m) => [m.email, m.role]),
  ).toEqual([
    [ADMIN_EMAIL, "owner"],
    [OWNER_EMAIL, "admin"],
  ]);
});

test("only owners and admins manage users, and a new role applies on the next call", async () => {
  const { asAdmin, asOffice, asDriver, memberId } = await setup();
  const office = await memberId(OFFICE_EMAIL);
  const driver = await memberId(DRIVER_EMAIL);

  for (const who of [asOffice, asDriver]) {
    await expect(who.query(api.members.list, {})).rejects.toThrow("Solo el administrador");
    await expect(
      who.mutation(api.members.add, { email: "amigo@example.com", role: "admin" }),
    ).rejects.toThrow("Solo el administrador");
    await expect(
      who.mutation(api.members.setRole, { memberId: office, role: "admin" }),
    ).rejects.toThrow("Solo el administrador");
    await expect(who.mutation(api.members.remove, { memberId: driver })).rejects.toThrow(
      "Solo el administrador",
    );
  }

  await asAdmin.mutation(api.members.setRole, { memberId: office, role: "admin" });
  expect(await asOffice.query(api.members.list, {})).toHaveLength(5);
  // The driver becomes office: the whole company's deliveries, but still no users.
  await asAdmin.mutation(api.members.setRole, { memberId: driver, role: "office" });
  expect(await asDriver.query(api.deliveries.list, { from: 0, to: 1 })).toEqual([]);
  await expect(asDriver.query(api.members.list, {})).rejects.toThrow("Solo el administrador");
});

test("a company's admin can't touch the users of another one", async () => {
  const { asAdmin, asRivalAdmin, memberId } = await setup();
  const driver = await memberId(DRIVER_EMAIL);

  await expect(
    asRivalAdmin.mutation(api.members.setRole, { memberId: driver, role: "admin" }),
  ).rejects.toThrow("Ese usuario ya no existe");
  await expect(asRivalAdmin.mutation(api.members.remove, { memberId: driver })).rejects.toThrow(
    "Ese usuario ya no existe",
  );
  expect((await asRivalAdmin.query(api.members.list, {})).map((m) => m.email)).toEqual([
    "oficina@rival.example",
    RIVAL_DRIVER_EMAIL,
  ]);
  expect(await asAdmin.query(api.members.list, {})).toHaveLength(5);
});

test("the office's driver list is the company's drivers, plus anyone else who delivered", async () => {
  const { asAdmin, asOffice, asDriver, asRivalDriver, memberId, deliveryArgs } = await setup();
  const names = async (who: typeof asAdmin) =>
    (await who.query(api.users.listDrivers, {})).drivers.map((d) => [d.name, d.deliveryCount]);

  await asDriver.mutation(api.deliveries.create, await deliveryArgs({ invoice: "F-1" }));
  await asRivalDriver.mutation(api.deliveries.create, await deliveryArgs({ invoice: "F-1" }));
  expect(await names(asAdmin)).toEqual([
    ["Chofer Dos", 0],
    ["Chofer Uno", 1],
  ]);

  // Someone from the office covers a delivery: they can be given routes too.
  await asOffice.mutation(api.deliveries.create, await deliveryArgs({ invoice: "F-2" }));
  expect(await names(asOffice)).toEqual([
    ["Auxiliar", 1],
    ["Chofer Dos", 0],
    ["Chofer Uno", 1],
  ]);
  await expect(asDriver.query(api.users.listDrivers, {})).rejects.toThrow("Solo el administrador");

  // A removed driver is no longer offered for routes; their deliveries stay.
  await asAdmin.mutation(api.members.remove, { memberId: await memberId(DRIVER_EMAIL) });
  expect(await names(asAdmin)).toEqual([
    ["Auxiliar", 1],
    ["Chofer Dos", 0],
  ]);
  expect(await asAdmin.query(api.deliveries.list, { from: 0, to: Number.MAX_SAFE_INTEGER })).toHaveLength(2);
});

test("the employees list is the drivers and the salespeople, each counted by their own work", async () => {
  const base = await setupVisits();
  const { asAdmin, asOffice, asDriver, asSales, asRivalDriver, asRivalSales } = base;
  const { deliveryArgs, visitArgs, arrivalArgs } = base;
  const rows = async (who: typeof asAdmin = asAdmin) =>
    (await who.query(api.users.listEmployees, {})).employees.map((e) => [
      e.name,
      e.role,
      e.type,
      e.activityCount,
    ]);

  // Nobody from the office until they deliver.
  expect(await rows()).toEqual([
    ["Chofer Dos", "driver", "driver", 0],
    ["Chofer Uno", "driver", "driver", 0],
    ["Vendedor Dos", "sales", "sales", 0],
    ["Vendedora Uno", "sales", "sales", 0],
  ]);

  await asDriver.mutation(api.deliveries.create, await deliveryArgs({ invoice: "F-1" }));
  await asRivalDriver.mutation(api.deliveries.create, await deliveryArgs({ invoice: "F-1" }));
  const visit = await visitArgs();
  await asSales.mutation(api.visits.report, visit);
  await asRivalSales.mutation(api.visits.report, await visitArgs());
  // A cancelled visit, started after the other one, isn't work done.
  await asSales.mutation(
    api.visits.record,
    arrivalArgs({ arrivedAt: Date.now() - 60_000, discardedAt: Date.now() }),
  );
  await asOffice.mutation(api.deliveries.create, await deliveryArgs({ invoice: "F-2" }));

  const { employees } = await asOffice.query(api.users.listEmployees, {});
  expect(employees.map((e) => [e.name, e.role, e.type, e.activityCount])).toEqual([
    ["Auxiliar", "office", "driver", 1],
    ["Chofer Dos", "driver", "driver", 0],
    ["Chofer Uno", "driver", "driver", 1],
    ["Vendedor Dos", "sales", "sales", 0],
    ["Vendedora Uno", "sales", "sales", 1],
  ]);
  const byName = (name: string) => employees.find((e) => e.name === name)!;
  expect(byName("Vendedora Uno")).toMatchObject({ email: SALES_EMAIL, lastActivityAt: visit.arrivedAt });
  expect(byName("Chofer Uno").lastActivityAt).toEqual(expect.any(Number));
  expect(byName("Chofer Dos").lastActivityAt).toBeNull();

  for (const who of [asDriver, asSales]) {
    await expect(who.query(api.users.listEmployees, {})).rejects.toThrow("Solo el administrador");
  }
});

test("the employees list goes by the role someone has now, and names who hasn't signed in", async () => {
  const { asAdmin, asDriver, asSales, memberId, deliveryArgs, visitArgs } = await setupVisits();
  const list = () => asAdmin.query(api.users.listEmployees, {});

  await asDriver.mutation(api.deliveries.create, await deliveryArgs({ invoice: "F-1" }));
  await asSales.mutation(api.visits.report, await visitArgs());

  // A driver who moves to sales starts from zero here: their deliveries stay in Entregas.
  await asAdmin.mutation(api.members.setRole, { memberId: await memberId(DRIVER_EMAIL), role: "sales" });
  expect((await list()).employees.find((e) => e.name === "Chofer Uno")).toMatchObject({
    role: "sales",
    type: "sales",
    activityCount: 0,
    lastActivityAt: null,
  });
  // And a salesperson who moves to the office has no deliveries to be listed by.
  await asAdmin.mutation(api.members.setRole, { memberId: await memberId(SALES_EMAIL), role: "office" });
  expect((await list()).employees.map((e) => e.name)).toEqual([
    "Chofer Dos",
    "Chofer Uno",
    "Vendedor Dos",
  ]);

  expect((await list()).pending).toEqual([]);
  await asAdmin.mutation(api.members.add, { email: "vende@example.com", role: "sales" });
  await asAdmin.mutation(api.members.add, { email: "maneja@example.com", role: "driver" });
  await asAdmin.mutation(api.members.add, { email: "apoyo@example.com", role: "office" });
  expect((await list()).pending).toEqual([
    { email: "maneja@example.com", role: "driver" },
    { email: "vende@example.com", role: "sales" },
  ]);
});

test("an admin makes someone a salesperson, who then gets their own app", async () => {
  const { asAdmin, asDriver, memberId, signIn, deliveryArgs } = await setup();
  const members = async () => await asAdmin.query(api.members.list, {});
  const driver = await memberId(DRIVER_EMAIL);

  await asAdmin.mutation(api.members.add, { email: SALES_EMAIL, role: "sales" });
  // Listed after the drivers, and pending until they sign in.
  expect((await members()).map((m) => m.role)).toEqual(["owner", "admin", "office", "driver", "driver", "sales"]);

  const asSales = await signIn("Vendedora", SALES_EMAIL);
  expect(await asSales.query(api.users.me)).toMatchObject({
    // App versions from before companies have no screen for them.
    role: null,
    memberRole: "sales",
    can: ["visit"],
  });

  // A driver who becomes a salesperson is no longer offered with the drivers
  // for routes, even having delivered, and can't register deliveries any more.
  await asDriver.mutation(api.deliveries.create, await deliveryArgs());
  await asAdmin.mutation(api.members.setRole, { memberId: driver, role: "sales" });
  expect((await asAdmin.query(api.users.listDrivers, {})).drivers.map((d) => d.name)).toEqual(["Chofer Dos"]);
  await expect(asDriver.mutation(api.deliveries.create, await deliveryArgs({ invoice: "F-2" }))).rejects.toThrow(
    "no registra entregas",
  );
  expect(await asDriver.query(api.visits.listMine, {})).toEqual([]);

  // And back.
  await asAdmin.mutation(api.members.setRole, { memberId: driver, role: "driver" });
  expect((await asAdmin.query(api.users.listDrivers, {})).drivers.map((d) => d.name)).toEqual([
    "Chofer Dos",
    "Chofer Uno",
  ]);
});

test("only salespeople who have signed in can be given a route or filtered by", async () => {
  const { asAdmin, asOffice, memberId, signIn } = await setupVisits();
  const names = async () => (await asOffice.query(api.users.listSalespeople, {})).map((s) => s.name);
  expect(await names()).toEqual(["Vendedor Dos", "Vendedora Uno"]);

  // Authorized, but hasn't opened the app yet: there is nobody to name.
  await asAdmin.mutation(api.members.add, { email: "nueva-vendedora@example.com", role: "sales" });
  expect(await names()).toEqual(["Vendedor Dos", "Vendedora Uno"]);
  expect((await asAdmin.query(api.users.listEmployees, {})).pending).toEqual([
    { email: "nueva-vendedora@example.com", role: "sales" },
  ]);

  await signIn("Ana Vendedora", "nueva-vendedora@example.com");
  expect(await names()).toEqual(["Ana Vendedora", "Vendedor Dos", "Vendedora Uno"]);

  // Someone who stops being a salesperson is no longer offered; a driver never was.
  await asAdmin.mutation(api.members.setRole, { memberId: await memberId(SALES_EMAIL), role: "driver" });
  expect(await names()).toEqual(["Ana Vendedora", "Vendedor Dos"]);
  await asAdmin.mutation(api.members.remove, { memberId: await memberId(OTHER_SALES_EMAIL) });
  expect(await names()).toEqual(["Ana Vendedora"]);
});

test("an admin makes someone both a driver and a salesperson, who then does both", async () => {
  const { asAdmin, asDriver, memberId, deliveryArgs, visitArgs } = await setupVisits();
  const drivers = async () => await asAdmin.query(api.users.listDrivers, {});
  const salespeople = async () =>
    (await asAdmin.query(api.users.listSalespeople, {})).map((s) => s.name);
  const employees = async () => await asAdmin.query(api.users.listEmployees, {});

  await asAdmin.mutation(api.members.setRole, {
    memberId: await memberId(DRIVER_EMAIL),
    role: "driverSales",
  });
  expect(await asDriver.query(api.users.me)).toMatchObject({
    // App versions from before companies know them as the driver they also are.
    role: "driver",
    memberRole: "driverSales",
    can: ["deliver", "visit"],
  });
  // Listed between the drivers and the salespeople.
  expect((await asAdmin.query(api.members.list, {})).map((m) => m.role)).toEqual([
    "owner",
    "admin",
    "office",
    "driver",
    "driverSales",
    "sales",
    "sales",
  ]);

  // Offered for routes of either kind, before having visited anyone.
  expect((await drivers()).drivers.map((d) => d.name)).toEqual(["Chofer Dos", "Chofer Uno"]);
  expect(await salespeople()).toEqual(["Chofer Uno", "Vendedor Dos", "Vendedora Uno"]);

  // They register both, each with the list of clients it picks from.
  await asDriver.mutation(api.deliveries.create, await deliveryArgs({ invoice: "F-1" }));
  await asDriver.mutation(api.visits.report, await visitArgs());
  await asDriver.query(api.clients.list, {});
  await asDriver.query(api.clients.listForVisits, {});
  expect(await asDriver.query(api.deliveries.listMine, { since: 0 })).toHaveLength(1);
  expect(await asDriver.query(api.visits.listMine, {})).toHaveLength(1);

  // In Empleados they count once for each: by their deliveries and by their visits.
  expect((await employees()).employees.filter((e) => e.name === "Chofer Uno")).toMatchObject([
    { role: "driverSales", type: "driver", activityCount: 1 },
    { role: "driverSales", type: "sales", activityCount: 1 },
  ]);

  // Someone given both who hasn't signed in is pending as a driver too.
  await asAdmin.mutation(api.members.add, { email: "ambos@example.com", role: "driverSales" });
  expect((await employees()).pending).toEqual([{ email: "ambos@example.com", role: "driverSales" }]);
  expect((await drivers()).pendingEmails).toEqual(["ambos@example.com"]);

  // Doing both is still not the office.
  await expect(asDriver.query(api.users.listEmployees, {})).rejects.toThrow("Solo el administrador");
});
