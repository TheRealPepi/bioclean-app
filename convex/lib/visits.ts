// Shared by the backend and the frontend (visit report). A report saved on the
// phone can't be edited once it is waiting to upload, so the phone checks it
// with these same rules before saving: the server must never surprise it.

import { clientStatus, type ClientStanding, type ClientStatus } from "./clientStatus";
import { isIsoDate } from "./dates";
import { isValidPoint, type Point } from "./geo";
import { cleanPhone, cleanText, isPhone } from "./text";

export const VISIT_TYPES = ["prospecto", "cliente_actual", "cliente_inactivo"] as const;
export type VisitType = (typeof VISIT_TYPES)[number];

const VISIT_TYPE_OF: Record<ClientStatus, VisitType> = {
  prospecto: "prospecto",
  activo: "cliente_actual",
  inactivo: "cliente_inactivo",
};

/**
 * The type of a visit to a client, as of `now`. The salesperson doesn't choose
 * it: a new name or a prospect is a prospect, and a client is current unless
 * its last delivery was long ago (`clientStatus`, the rule the office's list
 * uses too). The phone works it out when it knows the client; the server does
 * for a visit that came without one.
 */
export function visitTypeFor(client: ClientStanding | undefined, now: number): VisitType {
  return client ? VISIT_TYPE_OF[clientStatus(client, now)] : "prospecto";
}

export const VISIT_RESULTS = ["pedido", "cotizacion", "muestra", "volver", "no_interesado"] as const;
export type VisitResult = (typeof VISIT_RESULTS)[number];

export const VISIT_REJECTIONS = ["precio", "proveedor", "no_decide", "otro"] as const;
export type VisitRejection = (typeof VISIT_REJECTIONS)[number];

export const MAX_CONTACT_NAME = 80;
export const MAX_CONTACT_ROLE = 60;
export const MAX_NEXT_STEP = 200;
const MAX_ORDER_AMOUNT = 1_000_000_000;

type VisitContact = { name: string; role: string; whatsapp: string };

/** A visit that ended in "no interesado" has nothing to follow up. */
export const needsFollowUp = (result: VisitResult) => result !== "no_interesado";

/** What is wrong with who they spoke with, or null. */
export function contactProblem(contact: VisitContact, phoneCountryCode: string): string | null {
  const name = cleanText(contact.name);
  const role = cleanText(contact.role);
  if (!name) return "Escribe el nombre de la persona con quien hablaste.";
  if (name.length > MAX_CONTACT_NAME) return "El nombre es demasiado largo.";
  if (!role) return "Elige o escribe el puesto de la persona.";
  if (role.length > MAX_CONTACT_ROLE) return "El puesto es demasiado largo.";
  const whatsapp = cleanPhone(contact.whatsapp, phoneCountryCode);
  if (!whatsapp) return "Escribe el WhatsApp de la persona.";
  if (!isPhone(whatsapp)) {
    return `El número de WhatsApp no es válido. Escríbelo con 10 dígitos, o con clave de país: +${phoneCountryCode} 987 123 4567.`;
  }
  return null;
}

/** What is missing from the result and what it asks for, or null. */
export function resultProblem(visit: {
  result: VisitResult | undefined;
  orderAmount?: number;
  rejectionReason?: VisitRejection;
}): string | null {
  if (!visit.result) return "Elige el resultado de la visita.";
  if (visit.result === "pedido") {
    const amount = visit.orderAmount;
    if (amount === undefined || !Number.isFinite(amount) || amount <= 0) {
      return "Escribe el monto del pedido.";
    }
    if (amount > MAX_ORDER_AMOUNT) return "El monto del pedido es demasiado grande.";
  }
  if (visit.result === "no_interesado" && !visit.rejectionReason) {
    return "Elige por qué no le interesó.";
  }
  return null;
}

/**
 * What is missing from the next step and its day, or null. `visitDay` is the
 * day of the visit ("YYYY-MM-DD", in the company's time): the follow-up can't
 * be before it.
 */
export function followUpProblem(
  visit: { result: VisitResult | undefined; nextStep?: string; followUpOn?: string },
  visitDay: string,
): string | null {
  if (!visit.result || !needsFollowUp(visit.result)) return null;
  const nextStep = cleanText(visit.nextStep ?? "");
  if (!nextStep) return "Elige o escribe el próximo paso.";
  if (nextStep.length > MAX_NEXT_STEP) return "El próximo paso es demasiado largo.";
  const followUpOn = visit.followUpOn ?? "";
  if (!followUpOn) return "Elige la fecha de seguimiento.";
  if (!isIsoDate(followUpOn)) return "La fecha de seguimiento no es válida.";
  if (followUpOn < visitDay) return "La fecha de seguimiento no puede ser anterior a la visita.";
  return null;
}

/** The first thing wrong with a visit's report, as a message for the salesperson, or null. */
export function reportProblem(
  report: {
    contact: VisitContact;
    result: VisitResult | undefined;
    orderAmount?: number;
    rejectionReason?: VisitRejection;
    nextStep?: string;
    followUpOn?: string;
    /** Day of the visit, "YYYY-MM-DD" in the company's time. */
    visitDay: string;
  },
  phoneCountryCode: string,
): string | null {
  return (
    contactProblem(report.contact, phoneCountryCode) ??
    resultProblem(report) ??
    followUpProblem(report, report.visitDay)
  );
}

// ───── The clock: the arrival, "Terminar visita" and what the visit is meanwhile ─────

/** A GPS fix, as the phone gives it. */
type VisitPoint = Point & { accuracy?: number };

/**
 * When and where a visit started and ended, as told by the salesperson's taps.
 * The phone sends all it knows every time; the server only ever adds to what
 * it has (`mergeVisitFacts`).
 */
export type VisitFacts = {
  arrivedAt: number;
  location?: VisitPoint;
  leftAt?: number;
  leftLocation?: VisitPoint;
  departureMissed?: boolean;
  discardedAt?: number;
};

/** `time`, but never before the arrival nor in the future (the phone's clock may be off). */
export function timeAfterArrival(time: number, arrivedAt: number, now: number): number {
  return Number.isFinite(time) ? Math.max(arrivedAt, Math.min(time, now)) : now;
}

/**
 * What the server keeps of a visit's clock after the phone sends `incoming`.
 * Whatever is already stored wins, so sending the same thing again, or late,
 * or in another order, changes nothing; the only thing ever taken back is
 * `departureMissed`, when the real departure turns up (it was still waiting on
 * the phone). Nothing is refused: a wrong time is brought into range and a
 * wrong position is left out.
 */
export function mergeVisitFacts(
  stored: VisitFacts | null,
  incoming: VisitFacts,
  now: number,
): VisitFacts {
  const arrivedAt =
    stored?.arrivedAt ?? (Number.isFinite(incoming.arrivedAt) ? Math.min(incoming.arrivedAt, now) : now);
  const time = (t: number | undefined) =>
    t === undefined ? undefined : timeAfterArrival(t, arrivedAt, now);
  const point = (p: VisitPoint | undefined) => (p && isValidPoint(p) ? p : undefined);

  const leftAt = stored?.leftAt ?? time(incoming.leftAt);
  const missed = leftAt === undefined && Boolean(stored?.departureMissed || incoming.departureMissed);
  return {
    arrivedAt,
    location: stored?.location ?? point(incoming.location),
    leftAt,
    // Where they left from only means something with when.
    leftLocation:
      leftAt === undefined ? undefined : (stored?.leftLocation ?? point(incoming.leftLocation)),
    departureMissed: missed ? true : undefined,
    discardedAt: stored?.discardedAt ?? time(incoming.discardedAt),
  };
}

/** After this long without "Terminar visita", the salesperson has most likely left without tapping it. */
export const STALE_AFTER_MS = 12 * 60 * 60 * 1000;

/** What of a visit says how far along it is; a missing fact can be undefined or null. */
export type VisitProgress = {
  arrivedAt: number;
  leftAt?: number | null;
  departureMissed?: boolean | null;
  discardedAt?: number | null;
  reportedAt?: number | null;
};

/** Nobody has said the visit ended: no "Terminar visita", no missed departure, no discard. */
export const isVisitOpen = (visit: VisitProgress) =>
  visit.leftAt == null && !visit.departureMissed && visit.discardedAt == null;

/**
 * Nobody knows when they left: it was marked so, or it has been open for so
 * long that they surely did.
 */
export const departureUnrecorded = (visit: VisitProgress, now: number) =>
  visit.discardedAt == null &&
  visit.leftAt == null &&
  (Boolean(visit.departureMissed) || now - visit.arrivedAt > STALE_AFTER_MS);

export const VISIT_STATUSES = ["en_visita", "sin_reporte", "completa", "descartada"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

/**
 * - en_visita: they arrived and, as far as anyone knows, are still there.
 * - sin_reporte: they left (or must have) and haven't said how it went.
 * - completa: they left and the report is saved.
 * - descartada: the salesperson discarded it.
 */
export function visitStatus(visit: VisitProgress, now: number): VisitStatus {
  if (visit.discardedAt != null) return "descartada";
  if (visit.leftAt == null && !departureUnrecorded(visit, now)) return "en_visita";
  return visit.reportedAt == null ? "sin_reporte" : "completa";
}

/**
 * What a visit keeps of what depends on its result: the amount only for an
 * order, the reason only when not interested, the follow-up for all the others.
 */
export function resultFields(visit: {
  result: VisitResult;
  orderAmount?: number;
  rejectionReason?: VisitRejection;
  nextStep?: string;
  followUpOn?: string;
}) {
  const followUp = needsFollowUp(visit.result);
  return {
    orderAmount:
      visit.result === "pedido" && visit.orderAmount !== undefined
        ? Math.round(visit.orderAmount * 100) / 100
        : undefined,
    rejectionReason: visit.result === "no_interesado" ? visit.rejectionReason : undefined,
    nextStep: followUp ? cleanText(visit.nextStep ?? "") || undefined : undefined,
    followUpOn: followUp ? visit.followUpOn || undefined : undefined,
  };
}
