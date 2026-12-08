import { expect, test } from "vitest";
import { DAY_MS } from "../../convex/lib/dates";
import {
  clientStatus,
  countClientStatuses,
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
