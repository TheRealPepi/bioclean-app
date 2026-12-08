// The steps of a visit's two wizards, and what each one needs before the
// salesperson can go on: the check-in on arriving (who they're visiting and
// where they are) and the report of how it went. The rules of the data itself
// are the server's (convex/lib/visits). Leaving is one tap on the home screen.
import {
  contactProblem,
  followUpProblem,
  needsFollowUp,
  resultProblem,
} from "../../convex/lib/visits";
import { DAY_MS } from "../../convex/lib/dates";
import type { LatLng } from "./draft";
import { parseAmount, type VisitType } from "./visit";
import type { CheckIn, ReportDraft } from "./localVisit";

// ───── Check-in ─────

export type CheckInStepKey = "client" | "location" | "confirm";

export const CHECK_IN_STEPS: { key: CheckInStepKey; title: string; hint?: string }[] = [
  { key: "client", title: "Cliente o prospecto", hint: "Elígelo de la lista o escribe uno nuevo." },
  { key: "location", title: "Ubicación", hint: "Dónde estás ahora, como comprobante de la visita." },
  {
    key: "confirm",
    title: "Empieza tu visita",
    hint: "La hora de llegada será la del momento en que la empieces.",
  },
];

/** The check-in while it is being filled in. Nothing of it is saved until it is confirmed. */
export type CheckInDraft = {
  clientId?: CheckIn["clientId"];
  clientName: string;
  /** Set with the client (`visitTypeFor`): the salesperson doesn't choose it. */
  type?: VisitType;
  location?: LatLng;
  /** When the phone gave `location`. */
  locatedAt?: number;
};

/** A position this old no longer says where they are when they confirm. */
export const LOCATION_FRESH_MS = 5 * 60_000;

/** What a step of the check-in still needs, as a message for the salesperson, or null. */
export function checkInStepProblem(key: CheckInStepKey, d: CheckInDraft, now: number): string | null {
  switch (key) {
    case "client":
      return d.clientName.trim() ? null : "Elige el cliente o escribe uno nuevo.";
    case "location":
      if (!d.location) return "Falta tu ubicación.";
      return now - (d.locatedAt ?? 0) > LOCATION_FRESH_MS
        ? "La ubicación es de hace rato. Actualízala antes de confirmar."
        : null;
    case "confirm":
      return checkInStepProblem("client", d, now) ?? checkInStepProblem("location", d, now);
  }
}

/** A check-in with nothing missing (`checkInStepProblem("confirm", …)`), as the visit keeps it. */
export function confirmedCheckIn(d: CheckInDraft): CheckIn {
  return {
    ...(d.clientId ? { clientId: d.clientId } : {}),
    clientName: d.clientName,
    // Only missing if the client was set without it: then nothing is known of them.
    type: d.type ?? visitTypeFor(undefined, 0),
    location: d.location!,
  };
}

// ───── Report ─────

export type VisitStepKey = "storefront" | "contact" | "result" | "next" | "finish";

type Step = { key: VisitStepKey; title: string; hint?: string };

const STEPS: Step[] = [
  {
    key: "storefront",
    title: "Foto de la fachada",
    hint: "La fachada o el letrero del negocio, tomada ahora con la cámara.",
  },
  { key: "contact", title: "¿Con quién hablaste?" },
  { key: "result", title: "Resultado" },
  { key: "next", title: "Próximo paso", hint: "Qué sigue con este cliente y cuándo." },
  {
    key: "finish",
    title: "Revisa el reporte",
    hint: "Al tocar «Guardar reporte» ya no se puede cambiar.",
  },
];

/** The steps of this report: a visit that ended in "sin interés" has nothing to follow up. */
export function visitSteps(draft: Pick<ReportDraft, "result">): Step[] {
  if (draft.result && !needsFollowUp(draft.result)) return STEPS.filter((s) => s.key !== "next");
  return STEPS;
}

/** What the rules need to know besides the report. */
export type VisitContext = {
  phoneCountryCode: string;
  /** Day of the visit, "YYYY-MM-DD" in the company's time. */
  visitDay: string;
};

/** What a step still needs, as a message for the salesperson, or null. */
export function visitStepProblem(key: VisitStepKey, d: ReportDraft, context: VisitContext): string | null {
  switch (key) {
    case "storefront":
      return d.photos.storefront ? null : "Toma la foto de la fachada o del letrero.";
    case "contact":
      return contactProblem(d.contact, context.phoneCountryCode);
    case "result":
      return resultProblem({
        result: d.result,
        orderAmount: parseAmount(d.orderAmount),
        rejectionReason: d.rejectionReason,
      });
    case "next":
      return followUpProblem(
        { result: d.result, nextStep: d.nextStep, followUpOn: d.followUpOn },
        context.visitDay,
      );
    case "finish":
      for (const step of visitSteps(d)) {
        if (step.key === "finish") continue;
        const problem = visitStepProblem(step.key, d, context);
        if (problem) return problem;
      }
      return null;
  }
}

export const isVisitStepValid = (key: VisitStepKey, d: ReportDraft, context: VisitContext) =>
  visitStepProblem(key, d, context) === null;

/** A client that hasn't been delivered to for this long is taken as inactive. */
const INACTIVE_AFTER_MS = 90 * DAY_MS;

/**
 * The type of a visit to a client. The salesperson doesn't choose it: a new
 * name or a prospect is a prospect, and a client is current unless its last
 * delivery was long ago.
 */
export function visitTypeFor(
  client: { prospect: boolean; lastDeliveryAt: number | null } | undefined,
  now: number,
): VisitType {
  if (!client || client.prospect) return "prospecto";
  if (client.lastDeliveryAt !== null && now - client.lastDeliveryAt > INACTIVE_AFTER_MS) {
    return "cliente_inactivo";
  }
  return "cliente_actual";
}
