import { expect, test } from "vitest";
import { MAPS_STOPS_PER_LINK } from "./maps";
import {
  legLabel,
  onlyAssignee,
  routeAssignment,
  routeMessage,
  stopsLabel,
  stopState,
  type RouteWaiting,
} from "./routes";

const ANA = { _id: "ana", name: "Ana" };
const BETO = { _id: "beto", name: "Beto" };
const CARLA = { _id: "carla", name: "Carla" };

test("the type of route is only asked of a company with both drivers and salespeople", () => {
  const drivers = [ANA, BETO];
  const salespeople = [CARLA];
  const ask = (pickedKind: "deliveries" | "visits" | null, assigneeId: string) =>
    routeAssignment({ drivers, salespeople, pickedKind, assigneeId });

  // Nothing chosen yet: the type comes first.
  expect(ask(null, "")).toEqual({ bothKinds: true, kind: null, people: [], chosen: false });
  // Editing a route: its type is that of whoever it is for.
  expect(ask(null, "carla")).toEqual({ bothKinds: true, kind: "visits", people: salespeople, chosen: true });
  expect(ask(null, "beto")).toMatchObject({ kind: "deliveries", people: drivers, chosen: true });
  // Whoever it was for is gone (they left the company): the type is asked again.
  expect(ask(null, "nadie")).toMatchObject({ kind: null, chosen: false });
  // The office picked the other type: the person of the first one no longer counts.
  expect(ask("visits", "beto")).toMatchObject({ kind: "visits", people: salespeople, chosen: false });
  expect(ask("deliveries", "beto")).toMatchObject({ kind: "deliveries", chosen: true });
});

test("someone who both delivers and visits doesn't say the type of their route", () => {
  // Carla does both: she is in both lists.
  const drivers = [ANA, CARLA];
  const salespeople = [CARLA];
  const ask = (
    pickedKind: "deliveries" | "visits" | null,
    routeKind: "deliveries" | "visits" | null = null,
  ) => routeAssignment({ drivers, salespeople, pickedKind, assigneeId: "carla", routeKind });

  // A new route for her: the office picks the type.
  expect(ask(null)).toEqual({ bothKinds: true, kind: null, people: [], chosen: false });
  expect(ask("deliveries")).toMatchObject({ kind: "deliveries", people: drivers, chosen: true });
  expect(ask("visits")).toMatchObject({ kind: "visits", people: salespeople, chosen: true });
  // Editing one of hers: it stays of what it was, until the office picks another.
  expect(ask(null, "deliveries")).toMatchObject({ kind: "deliveries", chosen: true });
  expect(ask(null, "visits")).toMatchObject({ kind: "visits", chosen: true });
  expect(ask("visits", "deliveries")).toMatchObject({ kind: "visits", chosen: true });
  // Someone who only delivers says it, whatever the route was before.
  expect(
    routeAssignment({ drivers, salespeople, pickedKind: null, assigneeId: "ana", routeKind: "visits" }),
  ).toMatchObject({ kind: "deliveries", chosen: true });

  // A company whose only person in the field does both is asked too.
  expect(
    routeAssignment({ drivers: [CARLA], salespeople: [CARLA], pickedKind: null, assigneeId: "carla" }),
  ).toMatchObject({ bothKinds: true, kind: null });
});

test("with only drivers or only salespeople the route is theirs", () => {
  const onlyDrivers = routeAssignment({ drivers: [ANA], salespeople: [], pickedKind: null, assigneeId: "" });
  expect(onlyDrivers).toEqual({ bothKinds: false, kind: "deliveries", people: [ANA], chosen: false });

  const onlySales = routeAssignment({ drivers: [], salespeople: [CARLA], pickedKind: null, assigneeId: "carla" });
  expect(onlySales).toEqual({ bothKinds: false, kind: "visits", people: [CARLA], chosen: true });

  // Nobody has signed in yet: there is nobody to give a route to.
  const nobody = routeAssignment({ drivers: [], salespeople: [], pickedKind: null, assigneeId: "" });
  expect(nobody).toEqual({ bothKinds: false, kind: null, people: [], chosen: false });
});

test("an only driver or salesperson is chosen without asking", () => {
  expect(onlyAssignee([CARLA])).toBe("carla");
  expect(onlyAssignee([ANA, BETO])).toBe("");
  expect(onlyAssignee([])).toBe("");
});

const CREATED = 1_800_000_000_000;
const STOP = { clientId: "c1", clientName: "Hotel Sol" };
const state = (waiting: RouteWaiting[], stop: Parameters<typeof stopState>[0] = STOP) =>
  stopState(stop, CREATED, waiting);

test("a stop ticks itself off when its delivery or visit is registered", () => {
  expect(state([])).toBe("pending");
  // The server has it.
  expect(state([], { ...STOP, done: true })).toBe("done");
  // A route kept on the phone by an older version of the app says `delivered`.
  expect(state([], { ...STOP, delivered: true })).toBe("done");
  expect(state([], { ...STOP, done: false, delivered: true })).toBe("pending");

  // Still on the phone: by the client's id, or by its name however it was typed.
  expect(state([{ clientId: "c1", clientName: "Otro nombre", at: CREATED + 1 }])).toBe("queued");
  expect(state([{ clientName: "  hotel SOL ", at: CREATED + 1 }])).toBe("queued");
  expect(state([{ clientId: "c2", clientName: "Hotel Luna", at: CREATED + 1 }])).toBe("pending");
  // A visit they're still on.
  expect(state([{ clientId: "c1", clientName: "Hotel Sol", at: CREATED + 1, ongoing: true }])).toBe("ongoing");
  // What the server has wins over what the phone still holds.
  expect(state([{ clientId: "c1", clientName: "Hotel Sol", at: CREATED + 1 }], { ...STOP, done: true })).toBe("done");
});

test("what was registered before the route was made is not of this route", () => {
  expect(state([{ clientId: "c1", clientName: "Hotel Sol", at: CREATED - 1 }])).toBe("pending");
  expect(state([{ clientId: "c1", clientName: "Hotel Sol", at: CREATED }])).toBe("queued");
});

const P = { lat: 20.5, lng: -86.95 };
const route = (kind: "deliveries" | "visits", stops: number, returnToBase = false) => ({
  kind,
  driverName: "Carla Pérez Gómez",
  expiresAt: Date.UTC(2026, 11, 8, 18),
  base: P,
  returnToBase,
  stops: Array.from({ length: stops }, (_, i) => ({
    clientName: `Cliente ${i + 1}`,
    location: { lat: P.lat + i / 100, lng: P.lng },
  })),
});

test("the message for WhatsApp says whose route it is, of what, and lists its stops", () => {
  const lines = routeMessage(route("visits", 2), "https://app.example").split("\n");
  expect(lines[0]).toBe("Ruta de visitas · Carla");
  expect(lines[1]).toBe("2 paradas");
  expect(lines.slice(3, 5)).toEqual(["1. Cliente 1", "2. Cliente 2"]);
  expect(lines).toContain("Abrir en Google Maps:");
  expect(lines.at(-1)).toBe("https://app.example");

  const delivery = routeMessage(route("deliveries", 1, true), "https://app.example").split("\n");
  expect(delivery[0]).toBe("Ruta de entregas · Carla");
  expect(delivery[1]).toBe("1 parada y regreso a la base");
});

test("a route with many stops is sent as one link per stretch", () => {
  const long = route("deliveries", MAPS_STOPS_PER_LINK + 1);
  const message = routeMessage(long, "https://app.example");
  expect(message).toContain("Abrir en Google Maps (un enlace por tramo):");
  expect(message).toContain(`Paradas 1 a ${MAPS_STOPS_PER_LINK}: https://`);
  expect(message).toContain(`Parada ${MAPS_STOPS_PER_LINK + 1}: https://`);

  expect(legLabel(0, long)).toBe(`Paradas 1 a ${MAPS_STOPS_PER_LINK}`);
  expect(legLabel(2, long)).toBe("Regreso a la base");
  expect(stopsLabel(1)).toBe("1 parada");
  expect(stopsLabel(3)).toBe("3 paradas");
});
