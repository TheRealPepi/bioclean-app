import { expect, test } from "vitest";
import { emptyReport, type ReportDraft } from "./localVisit";
import {
  CHECK_IN_STEPS,
  checkInStepProblem,
  confirmedCheckIn,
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
const FACHADA = new Blob(["fachada"]);
/** A check-in ready to confirm. */
const checkIn = (changes: Partial<CheckInDraft> = {}): CheckInDraft => ({
  clientName: "HOTEL NUEVO",
  type: "prospecto",
  storefront: FACHADA,
  ...changes,
});

const keys = (visit: Parameters<typeof visitSteps>[0]) => visitSteps(visit).map((s) => s.key);
const valid = (key: VisitStepKey, draft: Parameters<typeof visitStepProblem>[1]) =>
  visitStepProblem(key, draft, CONTEXT) === null;

test("checking in asks who they're visiting, then for the storefront photo, then to confirm", () => {
  expect(CHECK_IN_STEPS.map((s) => s.key)).toEqual(["client", "storefront", "confirm"]);

  expect(checkInStepProblem("client", checkIn({ clientName: " " }))).toContain("cliente");
  // The type of visit isn't asked for: it comes with the client.
  expect(checkInStepProblem("client", checkIn({ type: undefined }))).toBeNull();
  // The photo isn't the client step's business.
  expect(checkInStepProblem("client", { clientName: "HOTEL", type: "prospecto" })).toBeNull();

  expect(checkInStepProblem("storefront", checkIn({ storefront: undefined }))).toContain("fachada");
  expect(checkInStepProblem("storefront", checkIn())).toBeNull();

  // Confirming needs all of it, said in the order of the steps.
  expect(checkInStepProblem("confirm", checkIn())).toBeNull();
  expect(checkInStepProblem("confirm", checkIn({ clientName: "", storefront: undefined }))).toContain("cliente");
  expect(checkInStepProblem("confirm", checkIn({ storefront: undefined }))).toContain("fachada");
});

test("a confirmed check-in is what the visit keeps: the client, its type and the photo", () => {
  expect(confirmedCheckIn(checkIn())).toEqual({
    clientName: "HOTEL NUEVO",
    type: "prospecto",
    storefront: FACHADA,
  });
  const chosen = checkIn({ clientId: "client1" as CheckInDraft["clientId"], type: "cliente_actual" });
  expect(confirmedCheckIn(chosen)).toEqual({
    clientId: "client1",
    clientName: "HOTEL NUEVO",
    type: "cliente_actual",
    storefront: FACHADA,
  });
  // A new name is a prospect, whatever came with it.
  expect(confirmedCheckIn(checkIn({ type: undefined })).type).toBe("prospecto");
  // A client of the list that came without its type (a route stop, before the
  // list was on the phone) is not taken for a prospect: the server sets it.
  const fromStop = checkIn({ clientId: "client1" as CheckInDraft["clientId"], type: undefined });
  expect(confirmedCheckIn(fromStop)).toEqual({
    clientId: "client1",
    clientName: "HOTEL NUEVO",
    storefront: FACHADA,
  });
});

test("the report asks where they are first, and only for what this visit owes", () => {
  // They tapped "Terminar visita": the client and the photo are the check-in's.
  const left = { leftAt: NOW };
  const all = ["location", "contact", "result", "next", "finish"];
  expect(keys(left)).toEqual(all);
  expect(emptyReport().step).toBe(all[0]);
  for (const result of ["pedido", "cotizacion", "muestra", "volver"] as const) {
    expect(keys({ ...left, result })).toEqual(all);
  }
  // A visit that ended without interest has no next step to fill.
  expect(keys({ ...left, result: "no_interesado" })).toEqual(all.filter((k) => k !== "next"));
  // Nobody recorded the departure: where they are by now says nothing of it.
  expect(keys({})).toEqual(all.filter((k) => k !== "location"));
  // A visit without the check-in's photo (from before it took one) owes it here.
  expect(visitSteps(left, true).map((s) => s.key)).toEqual(["location", "storefront", ...all.slice(1)]);
});

test("each step asks for its own data", () => {
  expect(valid("location", complete())).toBe(false);
  expect(valid("location", { ...complete(), leftLocation: HERE })).toBe(true);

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
  // Where they are, of a visit with a departure to place.
  const left = { ...complete(), leftAt: NOW };
  expect(visitStepProblem("finish", left, CONTEXT)).toContain("ubicación");
  expect(visitStepProblem("finish", { ...left, leftLocation: HERE }, CONTEXT)).toBeNull();
  // The storefront photo, of a visit that owes it.
  const owed = { ...CONTEXT, askStorefront: true };
  expect(visitStepProblem("finish", complete({ photos: {} }), owed)).toContain("fachada");
  expect(visitStepProblem("finish", complete(), owed)).toBeNull();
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
