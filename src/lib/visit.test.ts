import { expect, test } from "vitest";
import { DAY_MS } from "../../convex/lib/dates";
import {
  countVisitResults,
  formatAmount,
  formatDuration,
  isVisitResult,
  isVisitStatus,
  isVisitType,
  parseAmount,
  visitDurationLabel,
  visitOutcome,
  visitTypeFor,
} from "./visit";

const NOW = Date.UTC(2026, 11, 7, 16);

test("the type of visit follows from what is known of the client", () => {
  expect(visitTypeFor(undefined, NOW)).toBe("prospecto");
  expect(visitTypeFor({ prospect: true, lastDeliveryAt: null }, NOW)).toBe("prospecto");
  expect(visitTypeFor({ prospect: false, lastDeliveryAt: NOW - 10 * DAY_MS }, NOW)).toBe("cliente_actual");
  expect(visitTypeFor({ prospect: false, lastDeliveryAt: NOW - 91 * DAY_MS }, NOW)).toBe(
    "cliente_inactivo",
  );
  // It ordered in a visit and hasn't been delivered to yet.
  expect(visitTypeFor({ prospect: false, lastDeliveryAt: null }, NOW)).toBe("cliente_actual");
});

test("durations and amounts read the way people say them", () => {
  expect(formatDuration(20_000)).toBe("menos de 1 min");
  expect(formatDuration(18 * 60_000 + 59_000)).toBe("18 min");
  expect(formatDuration(65 * 60_000)).toBe("1 h 05 min");
  expect(formatDuration(-5)).toBe("menos de 1 min");

  expect(formatAmount(1800)).toBe("$1,800");
  expect(formatAmount(1800.5)).toBe("$1,800.50");
  expect(formatAmount(1234567.89)).toBe("$1,234,567.89");
  expect(formatAmount(950)).toBe("$950");

  expect(parseAmount("1800")).toBe(1800);
  expect(parseAmount(" $ 1,800.50 ")).toBe(1800.5);
  expect(parseAmount("1800.")).toBe(1800);
  expect(parseAmount("")).toBeUndefined();
  expect(parseAmount("mil")).toBeUndefined();
  expect(parseAmount("1.234")).toBeUndefined();
  expect(parseAmount("-5")).toBeUndefined();
});

test("a visit says how long it lasted, or why nobody can tell", () => {
  const arrivedAt = NOW - 30 * 60_000;
  expect(visitDurationLabel({ arrivedAt, leftAt: NOW - 5 * 60_000 }, NOW)).toBe("25 min");
  expect(visitDurationLabel({ arrivedAt, leftAt: null }, NOW)).toBe("En visita");
  expect(visitDurationLabel({ arrivedAt, departureMissed: true }, NOW)).toBe("Salida sin registrar");
  // Open since yesterday: they left, and never said when.
  expect(visitDurationLabel({ arrivedAt: NOW - DAY_MS }, NOW)).toBe("Salida sin registrar");
  expect(visitDurationLabel({ arrivedAt, discardedAt: NOW }, NOW)).toBe("");
  // A discarded visit they did leave still lasted what it lasted.
  expect(visitDurationLabel({ arrivedAt, leftAt: NOW, discardedAt: NOW }, NOW)).toBe("30 min");
});

test("a visit shows how it ended only once it did, and never if it was discarded", () => {
  expect(visitOutcome({ result: "pedido", discardedAt: null })).toBe("pedido");
  expect(visitOutcome({ result: null, discardedAt: null })).toBeNull();
  // On the phone a missing fact is undefined, not null.
  expect(visitOutcome({})).toBeNull();
  expect(visitOutcome({ result: "muestra" })).toBe("muestra");
  expect(visitOutcome({ result: "pedido", discardedAt: NOW })).toBeNull();
});

test("the chips count the visits by how they ended, and all of them", () => {
  const counts = countVisitResults([
    { result: "pedido", discardedAt: null },
    { result: "pedido", discardedAt: null },
    { result: "no_interesado", discardedAt: null },
    // Still there, or without its report: in the total only.
    { result: null, discardedAt: null },
    // Discarded after its report: its result counts in none.
    { result: "cotizacion", discardedAt: NOW },
  ]);
  expect(counts).toEqual({ pedido: 2, cotizacion: 0, muestra: 0, volver: 0, no_interesado: 1, all: 5 });
  expect(countVisitResults([]).all).toBe(0);
});

test("only known results, types and statuses are accepted from a URL", () => {
  expect(isVisitResult("pedido")).toBe(true);
  expect(isVisitResult("vendido")).toBe(false);
  expect(isVisitResult(null)).toBe(false);

  expect(isVisitType("cliente_inactivo")).toBe(true);
  expect(isVisitType("inactivo")).toBe(false);
  expect(isVisitType(null)).toBe(false);

  expect(isVisitStatus("sin_reporte")).toBe(true);
  expect(isVisitStatus("pedido")).toBe(false);
  expect(isVisitStatus(null)).toBe(false);
});
