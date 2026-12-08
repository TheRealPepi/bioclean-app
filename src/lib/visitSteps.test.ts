import { expect, test } from "vitest";
import { DAY_MS } from "../../convex/lib/dates";
import { formatAmount, formatDuration, parseAmount, visitDurationLabel } from "./visit";
import { emptyReport, type ReportDraft } from "./localVisit";
import {
  CHECK_IN_STEPS,
  checkInStepProblem,
  confirmedCheckIn,
  isVisitStepValid,
  LOCATION_FRESH_MS,
  visitTypeFor,
  visitStepProblem,
  visitSteps,
  type CheckInDraft,
  type VisitStepKey,
} from "./visitSteps";

const CONTEXT = { phoneCountryCode: "52", visitDay: "2026-12-07" };
const NOW = Date.UTC(2026, 11, 7, 16);

/** A report with every step answered. */
const complete = (changes: Partial<ReportDraft> = {}): ReportDraft => ({
  ...emptyReport(),
  photos: { storefront: new Blob(["fachada"]) },
  contact: { name: "Ana López", role: "Compras", whatsapp: "987 123 4567" },
  result: "cotizacion",
  nextStep: "Enviar cotización",
  followUpOn: "2026-12-10",
  ...changes,
});

const HERE = { lat: 20.5, lng: -86.95, accuracy: 12 };
/** A check-in ready to confirm: the phone just said where it is. */
const checkIn = (changes: Partial<CheckInDraft> = {}): CheckInDraft => ({
  clientName: "HOTEL NUEVO",
  type: "prospecto",
  location: HERE,
  locatedAt: NOW - 20_000,
  ...changes,
});

const keys = (draft: Pick<ReportDraft, "result">) => visitSteps(draft).map((s) => s.key);
const valid = (key: VisitStepKey, draft: ReportDraft) => isVisitStepValid(key, draft, CONTEXT);

test("checking in asks who they're visiting, then where they are, then to confirm", () => {
  expect(CHECK_IN_STEPS.map((s) => s.key)).toEqual(["client", "location", "confirm"]);

  expect(checkInStepProblem("client", checkIn({ clientName: " " }), NOW)).toContain("cliente");
  // The type of visit isn't asked for: it comes with the client.
  expect(checkInStepProblem("client", checkIn({ type: undefined }), NOW)).toBeNull();
  // The position isn't the client step's business.
  expect(checkInStepProblem("client", { clientName: "HOTEL", type: "prospecto" }, NOW)).toBeNull();

  expect(checkInStepProblem("location", checkIn({ location: undefined }), NOW)).toContain("ubicación");
  expect(checkInStepProblem("location", checkIn(), NOW)).toBeNull();
  // Where they were a while ago isn't where they confirm from.
  expect(checkInStepProblem("location", checkIn({ locatedAt: NOW - LOCATION_FRESH_MS }), NOW)).toBeNull();
  expect(
    checkInStepProblem("location", checkIn({ locatedAt: NOW - LOCATION_FRESH_MS - 1 }), NOW),
  ).toContain("Actualízala");

  // Confirming needs all of it, said in the order of the steps.
  expect(checkInStepProblem("confirm", checkIn(), NOW)).toBeNull();
  expect(checkInStepProblem("confirm", checkIn({ clientName: "", location: undefined }), NOW)).toContain(
    "cliente",
  );
  expect(checkInStepProblem("confirm", checkIn({ location: undefined }), NOW)).toContain("ubicación");
});

test("a confirmed check-in is what the visit keeps: the client, its type and the position", () => {
  expect(confirmedCheckIn(checkIn())).toEqual({ clientName: "HOTEL NUEVO", type: "prospecto", location: HERE });
  const chosen = checkIn({ clientId: "client1" as CheckInDraft["clientId"], type: "cliente_actual" });
  expect(confirmedCheckIn(chosen)).toEqual({
    clientId: "client1",
    clientName: "HOTEL NUEVO",
    type: "cliente_actual",
    location: HERE,
  });
  // A client that came without its type is one nothing is known of: a prospect.
  expect(confirmedCheckIn(checkIn({ type: undefined })).type).toBe("prospecto");
});

test("a visit that ended without interest has no next step to fill", () => {
  // The client is the check-in's: the report starts at the first thing left to fill in.
  const all = ["storefront", "contact", "result", "next", "finish"];
  expect(keys({})).toEqual(all);
  expect(emptyReport().step).toBe(all[0]);
  for (const result of ["pedido", "cotizacion", "muestra", "volver"] as const) {
    expect(keys({ result })).toEqual(all);
  }
  expect(keys({ result: "no_interesado" })).toEqual(all.filter((k) => k !== "next"));
});

test("each step asks for its own data", () => {
  expect(valid("storefront", complete({ photos: {} }))).toBe(false);
  // The business card is optional.
  expect(valid("storefront", complete())).toBe(true);
  expect(valid("contact", complete())).toBe(true);

  expect(valid("contact", complete({ contact: { name: "Ana", role: "", whatsapp: "9871234567" } }))).toBe(false);
  expect(valid("contact", complete({ contact: { name: "Ana", role: "Dueña", whatsapp: "123" } }))).toBe(false);

  expect(valid("result", complete({ result: undefined }))).toBe(false);
  expect(valid("result", complete({ result: "pedido" }))).toBe(false);
  expect(valid("result", complete({ result: "pedido", orderAmount: "abc" }))).toBe(false);
  expect(valid("result", complete({ result: "pedido", orderAmount: "0" }))).toBe(false);
  expect(valid("result", complete({ result: "pedido", orderAmount: "1,800.50" }))).toBe(true);
  expect(valid("result", complete({ result: "no_interesado" }))).toBe(false);
  expect(valid("result", complete({ result: "no_interesado", rejectionReason: "precio" }))).toBe(true);

  expect(valid("next", complete({ nextStep: "" }))).toBe(false);
  expect(valid("next", complete({ followUpOn: "" }))).toBe(false);
  expect(valid("next", complete({ followUpOn: "2026-12-06" }))).toBe(false);
  expect(valid("next", complete({ followUpOn: CONTEXT.visitDay }))).toBe(true);
});

test("the report can only be saved with every step done", () => {
  expect(visitStepProblem("finish", complete(), CONTEXT)).toBeNull();
  expect(visitStepProblem("finish", complete({ photos: {} }), CONTEXT)).toContain("fachada");
  expect(visitStepProblem("finish", complete({ followUpOn: "" }), CONTEXT)).toContain("fecha de seguimiento");
  // Without interest the follow-up isn't asked for, even with nothing in it.
  const no = complete({ result: "no_interesado", rejectionReason: "otro", nextStep: "", followUpOn: "" });
  expect(visitStepProblem("finish", no, CONTEXT)).toBeNull();
  // What the first problem is follows the order of the steps.
  const noContact = { name: "", role: "", whatsapp: "" };
  expect(visitStepProblem("finish", complete({ contact: noContact, result: undefined }), CONTEXT)).toContain(
    "nombre de la persona",
  );
});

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
