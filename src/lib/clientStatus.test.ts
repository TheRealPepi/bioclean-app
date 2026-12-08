import { expect, test } from "vitest";
import { DAY_MS } from "../../convex/lib/dates";
import {
  CLIENT_STATUS_META,
  clientStatus,
  clientStatusChips,
  countClientStatuses,
  filterClients,
  INACTIVE_AFTER_MS,
  isClientStatus,
} from "./clientStatus";

const NOW = 400 * DAY_MS;

test("a prospect is one whatever its deliveries say", () => {
  expect(clientStatus({ prospect: true, lastDeliveryAt: null }, NOW)).toBe("prospecto");
  expect(clientStatus({ prospect: true, lastDeliveryAt: NOW }, NOW)).toBe("prospecto");
});

test("a client is inactive only once its last delivery is older than the limit", () => {
  const delivered = (ago: number) =>
    clientStatus({ prospect: false, lastDeliveryAt: NOW - ago }, NOW);
  expect(delivered(0)).toBe("activo");
  expect(delivered(INACTIVE_AFTER_MS)).toBe("activo");
  expect(delivered(INACTIVE_AFTER_MS + 1)).toBe("inactivo");
});

test("a client that was never delivered to is active: its first order is on the way", () => {
  expect(clientStatus({ prospect: false, lastDeliveryAt: null }, NOW)).toBe("activo");
});

test("the chips count each status, and all of them", () => {
  expect(countClientStatuses(["activo", "prospecto", "activo"])).toEqual({
    activo: 2,
    inactivo: 0,
    prospecto: 1,
    all: 3,
  });
  expect(countClientStatuses([]).all).toBe(0);
});

test("only the three statuses are accepted from a URL", () => {
  expect(isClientStatus("inactivo")).toBe(true);
  expect(isClientStatus("cliente")).toBe(false);
  expect(isClientStatus(null)).toBe(false);
});

test("the search narrows the counts; the chosen status only narrows the rows", () => {
  const clients = [
    { name: "HOTEL SOL", prospect: false, lastDeliveryAt: NOW - DAY_MS },
    { name: "HOTEL LUNA", prospect: false, lastDeliveryAt: NOW - INACTIVE_AFTER_MS - DAY_MS },
    { name: "HOTEL NUEVO", prospect: true, lastDeliveryAt: null },
    { name: "RESTAURANTE MAR", prospect: false, lastDeliveryAt: null },
  ];
  const hotels = (c: { name: string }) => c.name.startsWith("HOTEL");

  const all = filterClients(clients, { now: NOW, matches: () => true, selected: null });
  expect(all.counts).toEqual({ activo: 2, inactivo: 1, prospecto: 1, all: 4 });
  // Each row keeps what it had, plus its status as of now.
  expect(all.rows.map((c) => [c.name, c.status])).toEqual([
    ["HOTEL SOL", "activo"],
    ["HOTEL LUNA", "inactivo"],
    ["HOTEL NUEVO", "prospecto"],
    ["RESTAURANTE MAR", "activo"],
  ]);

  // A chip says how many a tap on it would show, whichever one is chosen now.
  const inactive = filterClients(clients, { now: NOW, matches: hotels, selected: "inactivo" });
  expect(inactive.counts).toEqual({ activo: 1, inactivo: 1, prospecto: 1, all: 3 });
  expect(inactive.rows.map((c) => c.name)).toEqual(["HOTEL LUNA"]);

  const none = filterClients(clients, { now: NOW, matches: () => false, selected: "activo" });
  expect(none).toEqual({ counts: { activo: 0, inactivo: 0, prospecto: 0, all: 0 }, rows: [] });
});

test("the filter has one chip per status, with its count, its color and what it means", () => {
  const chips = clientStatusChips({ activo: 3, inactivo: 0, prospecto: 2 });
  expect(chips.map((c) => [c.key, c.label, c.count])).toEqual([
    ["activo", "Activos", 3],
    ["inactivo", "Inactivos", 0],
    ["prospecto", "Prospectos", 2],
  ]);
  expect(chips[0].title).toBe(CLIENT_STATUS_META.activo.help);
  expect(chips[0].style).toMatchObject({ "--status-fg": CLIENT_STATUS_META.activo.fg });
});

test("what «Activo» says matches the rule: a client not delivered to yet is active too", () => {
  expect(CLIENT_STATUS_META.activo.help).toContain("90 días");
  expect(CLIENT_STATUS_META.activo.help).toContain("aún no se le entrega");
  expect(INACTIVE_AFTER_MS).toBe(90 * DAY_MS);
});
