import { expect, test } from "vitest";
import { isFarApart } from "./geo";
import {
  contactProblem,
  followUpProblem,
  needsFollowUp,
  resultFields,
  departureUnrecorded,
  isVisitOpen,
  mergeVisitFacts,
  reportProblem,
  resultProblem,
  STALE_AFTER_MS,
  visitStatus,
} from "./visits";

const CONTACT = { name: "Ana López", role: "Compras", whatsapp: "987 123 4567" };
const DAY = "2026-12-07";

test("who they spoke with needs a name, a job and a WhatsApp that can be written to", () => {
  expect(contactProblem(CONTACT, "52")).toBeNull();
  expect(contactProblem({ ...CONTACT, whatsapp: "+1 305 555 0100" }, "52")).toBeNull();
  expect(contactProblem({ ...CONTACT, name: "  " }, "52")).toContain("nombre");
  expect(contactProblem({ ...CONTACT, role: "" }, "52")).toContain("puesto");
  expect(contactProblem({ ...CONTACT, whatsapp: "" }, "52")).toContain("Escribe el WhatsApp");
  expect(contactProblem({ ...CONTACT, whatsapp: "123 4567" }, "52")).toContain("no es válido");
  expect(contactProblem({ ...CONTACT, name: "x".repeat(81) }, "52")).toContain("demasiado largo");
});

test("an order needs its amount, and not being interested needs the reason", () => {
  expect(resultProblem({ result: undefined })).toContain("Elige el resultado");
  expect(resultProblem({ result: "pedido" })).toContain("monto");
  expect(resultProblem({ result: "pedido", orderAmount: 0 })).toContain("monto");
  expect(resultProblem({ result: "pedido", orderAmount: NaN })).toContain("monto");
  expect(resultProblem({ result: "pedido", orderAmount: 2e9 })).toContain("demasiado grande");
  expect(resultProblem({ result: "pedido", orderAmount: 1500.5 })).toBeNull();
  expect(resultProblem({ result: "no_interesado" })).toContain("por qué");
  expect(resultProblem({ result: "no_interesado", rejectionReason: "precio" })).toBeNull();
  for (const result of ["cotizacion", "muestra", "volver"] as const) {
    expect(resultProblem({ result })).toBeNull();
  }
});

test("every result but not interested needs a next step and a day for it", () => {
  expect(needsFollowUp("no_interesado")).toBe(false);
  expect(followUpProblem({ result: "no_interesado" }, DAY)).toBeNull();
  for (const result of ["pedido", "cotizacion", "muestra", "volver"] as const) {
    expect(needsFollowUp(result)).toBe(true);
    expect(followUpProblem({ result }, DAY)).toContain("próximo paso");
    expect(followUpProblem({ result, nextStep: "Llamar" }, DAY)).toContain("fecha de seguimiento");
    expect(followUpProblem({ result, nextStep: "Llamar", followUpOn: "2026-12-10" }, DAY)).toBeNull();
  }
  const visit = { result: "volver" as const, nextStep: "Llamar" };
  // The same day is fine (come back in the afternoon); before the visit is a mistake.
  expect(followUpProblem({ ...visit, followUpOn: DAY }, DAY)).toBeNull();
  expect(followUpProblem({ ...visit, followUpOn: "2026-12-06" }, DAY)).toContain("anterior");
  expect(followUpProblem({ ...visit, followUpOn: "10/12/2026" }, DAY)).toContain("no es válida");
  expect(followUpProblem({ ...visit, nextStep: "x".repeat(201), followUpOn: DAY }, DAY)).toContain(
    "demasiado largo",
  );
});

test("a whole report is checked in the order the salesperson fills it", () => {
  const report = {
    contact: CONTACT,
    result: "cotizacion" as const,
    nextStep: "Enviar cotización",
    followUpOn: "2026-12-09",
    visitDay: DAY,
  };
  expect(reportProblem(report, "52")).toBeNull();
  expect(reportProblem({ ...report, contact: { ...CONTACT, name: "" }, result: undefined }, "52")).toContain(
    "nombre",
  );
  expect(reportProblem({ ...report, result: undefined }, "52")).toContain("resultado");
  expect(reportProblem({ ...report, followUpOn: "" }, "52")).toContain("fecha");
});

test("a visit only keeps what its result asks for", () => {
  const all = {
    orderAmount: 1500.129,
    rejectionReason: "precio" as const,
    nextStep: "  Enviar   cotización ",
    followUpOn: "2026-12-09",
  };
  expect(resultFields({ ...all, result: "pedido" })).toEqual({
    orderAmount: 1500.13,
    rejectionReason: undefined,
    nextStep: "Enviar cotización",
    followUpOn: "2026-12-09",
  });
  expect(resultFields({ ...all, result: "cotizacion" })).toEqual({
    orderAmount: undefined,
    rejectionReason: undefined,
    nextStep: "Enviar cotización",
    followUpOn: "2026-12-09",
  });
  expect(resultFields({ ...all, result: "no_interesado" })).toEqual({
    orderAmount: undefined,
    rejectionReason: "precio",
    nextStep: undefined,
    followUpOn: undefined,
  });
});

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const HERE = { lat: 20.5, lng: -86.95, accuracy: 8 };
const THERE = { lat: 20.6, lng: -86.9 };

test("the first thing the phone says about a visit's clock is what stays", () => {
  const arrival = { arrivedAt: NOW - 30 * MIN };
  expect(mergeVisitFacts(null, arrival, NOW)).toEqual({ arrivedAt: NOW - 30 * MIN });
  // JSON has no undefined: what isn't known isn't there.
  expect(JSON.stringify(mergeVisitFacts(null, arrival, NOW))).toBe(JSON.stringify(arrival));

  const stored = mergeVisitFacts(null, { ...arrival, location: HERE }, NOW);
  expect(stored).toMatchObject({ arrivedAt: NOW - 30 * MIN, location: HERE });
  // The same again, or less, changes nothing.
  expect(mergeVisitFacts(stored, { ...arrival, location: HERE }, NOW)).toEqual(stored);
  expect(mergeVisitFacts(stored, arrival, NOW)).toEqual(stored);
  // Nor does anything said differently later.
  expect(mergeVisitFacts(stored, { arrivedAt: NOW - 90 * MIN, location: THERE }, NOW)).toEqual(stored);

  const left = mergeVisitFacts(stored, { ...arrival, leftAt: NOW - 5 * MIN }, NOW);
  expect(left).toMatchObject({ leftAt: NOW - 5 * MIN });
  expect(left.leftLocation).toBeUndefined();
  // Where they left from can come after when.
  const withPlace = mergeVisitFacts(left, { ...arrival, leftAt: NOW - 5 * MIN, leftLocation: THERE }, NOW);
  expect(withPlace).toMatchObject({ leftAt: NOW - 5 * MIN, leftLocation: THERE });
  expect(mergeVisitFacts(withPlace, { ...arrival, leftAt: NOW, leftLocation: HERE }, NOW)).toEqual(withPlace);
  // But not without it.
  expect(mergeVisitFacts(stored, { ...arrival, leftLocation: THERE }, NOW).leftLocation).toBeUndefined();

  const discarded = mergeVisitFacts(stored, { ...arrival, discardedAt: NOW - MIN }, NOW);
  expect(discarded.discardedAt).toBe(NOW - MIN);
  expect(mergeVisitFacts(discarded, { ...arrival, discardedAt: NOW }, NOW).discardedAt).toBe(NOW - MIN);
  expect(mergeVisitFacts(discarded, arrival, NOW).discardedAt).toBe(NOW - MIN);
});

test("times are brought into range and impossible positions left out, never refused", () => {
  // The phone's clock is ahead.
  expect(mergeVisitFacts(null, { arrivedAt: NOW + 60 * MIN }, NOW).arrivedAt).toBe(NOW);
  expect(mergeVisitFacts(null, { arrivedAt: NaN }, NOW).arrivedAt).toBe(NOW);
  const stored = { arrivedAt: NOW - 30 * MIN };
  expect(mergeVisitFacts(stored, { ...stored, leftAt: NOW + 60 * MIN }, NOW).leftAt).toBe(NOW);
  // Leaving before arriving: the arrival is already known, so the departure gives way.
  expect(mergeVisitFacts(stored, { ...stored, leftAt: NOW - 60 * MIN }, NOW).leftAt).toBe(NOW - 30 * MIN);
  expect(mergeVisitFacts(stored, { ...stored, discardedAt: NOW - 60 * MIN }, NOW).discardedAt).toBe(
    NOW - 30 * MIN,
  );

  const nowhere = { lat: 200, lng: 0 };
  const merged = mergeVisitFacts(null, { ...stored, location: nowhere, leftAt: NOW, leftLocation: nowhere }, NOW);
  expect(merged).toMatchObject({ arrivedAt: NOW - 30 * MIN, leftAt: NOW });
  expect(merged.location).toBeUndefined();
  expect(merged.leftLocation).toBeUndefined();
  // A good one can still come later.
  expect(mergeVisitFacts(merged, { ...stored, location: HERE }, NOW).location).toEqual(HERE);
});

test("a missed departure only stands until the real one turns up", () => {
  const stored = { arrivedAt: NOW - 30 * MIN };
  const missed = mergeVisitFacts(stored, { ...stored, departureMissed: true }, NOW);
  expect(missed.departureMissed).toBe(true);
  expect(mergeVisitFacts(missed, stored, NOW).departureMissed).toBe(true);
  expect(mergeVisitFacts(stored, { ...stored, departureMissed: false }, NOW).departureMissed).toBeUndefined();

  // The "Terminar visita" was waiting on the phone when the visit got marked.
  const found = mergeVisitFacts(missed, { ...stored, leftAt: NOW - 10 * MIN }, NOW);
  expect(found.leftAt).toBe(NOW - 10 * MIN);
  expect(found.departureMissed).toBeUndefined();
  // And once they left, saying it was missed means nothing.
  expect(mergeVisitFacts(found, { ...stored, departureMissed: true }, NOW)).toEqual(found);
  expect(
    mergeVisitFacts(null, { ...stored, leftAt: NOW - 10 * MIN, departureMissed: true }, NOW).departureMissed,
  ).toBeUndefined();
});

test("how far along a visit is comes from what is known of it", () => {
  const arrivedAt = NOW - 30 * MIN;
  const open = { arrivedAt };
  expect(isVisitOpen(open)).toBe(true);
  expect(visitStatus(open, NOW)).toBe("en_visita");
  expect(departureUnrecorded(open, NOW)).toBe(false);
  // What the server sends for a missing fact is null.
  expect(visitStatus({ arrivedAt, leftAt: null, discardedAt: null, reportedAt: null }, NOW)).toBe("en_visita");

  // The report can be saved while still there.
  expect(visitStatus({ arrivedAt, reportedAt: NOW }, NOW)).toBe("en_visita");

  const left = { arrivedAt, leftAt: NOW - MIN };
  expect(isVisitOpen(left)).toBe(false);
  expect(visitStatus(left, NOW)).toBe("sin_reporte");
  expect(visitStatus({ ...left, reportedAt: NOW }, NOW)).toBe("completa");
  expect(departureUnrecorded(left, NOW)).toBe(false);

  const missed = { arrivedAt, departureMissed: true };
  expect(isVisitOpen(missed)).toBe(false);
  expect(departureUnrecorded(missed, NOW)).toBe(true);
  expect(visitStatus(missed, NOW)).toBe("sin_reporte");
  expect(visitStatus({ ...missed, reportedAt: NOW }, NOW)).toBe("completa");

  // Open since yesterday: nobody said so, but they aren't there any more.
  const stale = { arrivedAt: NOW - STALE_AFTER_MS - MIN };
  expect(isVisitOpen(stale)).toBe(true);
  expect(departureUnrecorded(stale, NOW)).toBe(true);
  expect(visitStatus(stale, NOW)).toBe("sin_reporte");
  expect(departureUnrecorded({ arrivedAt: NOW - STALE_AFTER_MS + MIN }, NOW)).toBe(false);
  expect(departureUnrecorded({ ...stale, leftAt: stale.arrivedAt + MIN }, NOW)).toBe(false);

  // Discarded comes before everything else.
  for (const visit of [open, left, missed, stale, { ...left, reportedAt: NOW }]) {
    const discarded = { ...visit, discardedAt: NOW };
    expect(visitStatus(discarded, NOW)).toBe("descartada");
    expect(isVisitOpen(discarded)).toBe(false);
    expect(departureUnrecorded(discarded, NOW)).toBe(false);
  }
});

test("leaving from far away shows, allowing for what the GPS may be off by", () => {
  const door = { lat: 20.5, lng: -86.95 };
  // About 55 m north, then about 550 m.
  const street = { lat: 20.5005, lng: -86.95 };
  const elsewhere = { lat: 20.505, lng: -86.95 };
  expect(isFarApart(door, door)).toBe(false);
  expect(isFarApart(door, street)).toBe(false);
  expect(isFarApart(door, elsewhere)).toBe(true);
  // A fix that only knows where it is within a kilometre proves nothing.
  expect(isFarApart(door, { ...elsewhere, accuracy: 1000 })).toBe(false);
  expect(isFarApart({ ...door, accuracy: 300 }, { ...elsewhere, accuracy: 300 })).toBe(false);
  expect(isFarApart({ ...door, accuracy: 20 }, { ...elsewhere, accuracy: 20 })).toBe(true);
});
