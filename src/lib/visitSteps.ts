// The steps of a visit's two wizards, and what each one needs before the
// salesperson can go on: the check-in on arriving (who they're visiting and
// the photo of the storefront, as proof they're there) and the report of how
// it went, which starts with where they are. The rules of the data itself are
// the server's (convex/lib/visits). Leaving is one tap on the home screen.
import {
  contactProblem,
  followUpProblem,
  needsFollowUp,
  resultProblem,
} from "../../convex/lib/visits";
import { parseAmount, visitTypeFor, type VisitType } from "./visit";
import type { CheckIn, LocalVisit, ReportDraft } from "./localVisit";

// ───── Check-in ─────

export type CheckInStepKey = "client" | "storefront" | "confirm";

export const CHECK_IN_STEPS: { key: CheckInStepKey; title: string; hint?: string }[] = [
  { key: "client", title: "Cliente o prospecto", hint: "Elígelo de la lista o escribe uno nuevo." },
  {
    key: "storefront",
    title: "Foto de la fachada",
    hint: "La fachada o el letrero del negocio, tomada ahora con la cámara, como comprobante de la visita.",
  },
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
  storefront?: Blob;
};

/** What a step of the check-in still needs, as a message for the salesperson, or null. */
export function checkInStepProblem(key: CheckInStepKey, d: CheckInDraft): string | null {
  switch (key) {
    case "client":
      return d.clientName.trim() ? null : "Elige el cliente o escribe uno nuevo.";
    case "storefront":
      return d.storefront ? null : "Toma la foto de la fachada o del letrero.";
    case "confirm":
      return checkInStepProblem("client", d) ?? checkInStepProblem("storefront", d);
  }
}

/** A check-in with nothing missing (`checkInStepProblem("confirm", …)`), as the visit keeps it. */
export function confirmedCheckIn(d: CheckInDraft): CheckIn {
  // A client set without its type (from a route stop, before the list is on
  // the phone) goes without one: the server knows the client and fills it in.
  const type = d.type ?? (d.clientId ? undefined : visitTypeFor(undefined, 0));
  return {
    ...(d.clientId ? { clientId: d.clientId } : {}),
    clientName: d.clientName,
    ...(type ? { type } : {}),
    storefront: d.storefront!,
  };
}

// ───── Report ─────

export type VisitStepKey = "location" | "storefront" | "contact" | "result" | "next" | "finish";

type Step = { key: VisitStepKey; title: string; hint?: string };

const STEPS: Step[] = [
  { key: "location", title: "Ubicación", hint: "Dónde estás ahora, como comprobante de la visita." },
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

/** What of a visit its report's steps and their rules look at, besides the report itself. */
type Departure = Pick<LocalVisit, "leftAt" | "leftLocation">;

/**
 * The steps of this report:
 * - where they are is only asked of a visit with a departure to place (not one
 *   whose departure nobody recorded: by then they are somewhere else);
 * - the storefront photo is the check-in's, so it is only asked for with
 *   `askStorefront`: a visit that has none (it started before the check-in
 *   took it) or whose photo can't be read any more;
 * - a visit that ended in "sin interés" has nothing to follow up.
 */
export function visitSteps(
  visit: Pick<ReportDraft, "result"> & Pick<Departure, "leftAt">,
  askStorefront = false,
): Step[] {
  return STEPS.filter((s) => {
    if (s.key === "location") return visit.leftAt !== undefined;
    if (s.key === "storefront") return askStorefront;
    if (s.key === "next") return !visit.result || needsFollowUp(visit.result);
    return true;
  });
}

/** What the rules need to know besides the visit. */
export type VisitContext = {
  phoneCountryCode: string;
  /** Day of the visit, "YYYY-MM-DD" in the company's time. */
  visitDay: string;
  /** The report asks for the storefront photo too (see `visitSteps`). */
  askStorefront?: boolean;
};

/** What a step still needs, as a message for the salesperson, or null. */
export function visitStepProblem(
  key: VisitStepKey,
  d: ReportDraft & Departure,
  context: VisitContext,
): string | null {
  switch (key) {
    case "location":
      return d.leftLocation ? null : "Falta tu ubicación.";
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
      for (const step of visitSteps(d, context.askStorefront)) {
        if (step.key === "finish") continue;
        const problem = visitStepProblem(step.key, d, context);
        if (problem) return problem;
      }
      return null;
  }
}
