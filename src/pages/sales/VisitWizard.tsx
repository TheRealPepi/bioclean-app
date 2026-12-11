import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { PhotoCapture } from "../../components/PhotoCapture";
import { FullScreenSpinner } from "../../components/Spinner";
import { WizardFrame } from "../../components/WizardFrame";
import { isoDate } from "../../lib/dates";
import type { DoneState } from "../../lib/fieldHome";
import {
  hasDeparted,
  isActive,
  listLocalVisits,
  reportOf,
  type LocalVisit,
  type ReportDraft,
} from "../../lib/localVisit";
import type { Me } from "../../lib/me";
import { PhotoReadError } from "../../lib/outbox";
import { useOnline } from "../../lib/useOnline";
import { useVisitsOutbox } from "../../lib/VisitsOutboxProvider";
import { visitStepProblem, visitSteps, type VisitStepKey } from "../../lib/visitSteps";
import { ContactStep, FinishStep, LocationStep, NextStep, ResultStep } from "./steps";

/** The report is filled in once the visit ended ("Terminar visita"), and only until it is saved. */
const canReport = (visit: LocalVisit | undefined): visit is LocalVisit =>
  visit !== undefined && hasDeparted(visit) && visit.reportSavedAt === undefined;

/**
 * The report of the visit they just ended: where they are, who they saw and
 * how it went. "Terminar visita" opens it, with the visit's times already
 * settled: however long it takes to fill in, saving it changes neither.
 */
export function VisitWizard({ me }: { me: Me }) {
  const navigate = useNavigate();
  const online = useOnline();
  const outbox = useVisitsOutbox()!;

  // The visit as it is on the phone when the wizard opens, read from there and
  // not from what the home screen last saw: the report may have been edited
  // since. `null` when there is none to report.
  const [visit, setVisit] = useState<LocalVisit | null | undefined>(undefined);
  // The storefront photo is the check-in's. The report only asks for it when
  // the visit has none as the wizard opens (it started before the check-in
  // took it), or when the one it has can't be read. Not worked out again as
  // they take it: the step they're on wouldn't go away under them.
  const [askStorefront, setAskStorefront] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void listLocalVisits(me._id)
      .then((all) => all.find(isActive))
      .catch(() => undefined)
      .then((active) => {
        const toReport = canReport(active) ? active : null;
        setAskStorefront(toReport !== null && !toReport.photos.storefront);
        setVisit(toReport);
      });
  }, [me._id]);

  if (visit === undefined) return <FullScreenSpinner />;
  if (visit === null) return <Navigate to="/" replace />;

  const steps = visitSteps(visit, askStorefront);
  const found = steps.findIndex((s) => s.key === visit.step);
  const stepIndex = found === -1 ? 0 : found;
  const step = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;
  const context = {
    phoneCountryCode: me.company.phoneCountryCode,
    visitDay: isoDate(visit.arrivedAt),
    askStorefront,
  };

  // Kept on the phone as it is typed: they can close the app and come back to it.
  const patch = (changes: Partial<ReportDraft>) => {
    setError(null);
    setVisit((v) => v && { ...v, ...changes });
    outbox.patchReport(visit.id, changes);
  };

  // Where they are isn't part of the report: it is the visit's, like its times.
  const locate = (leftLocation: NonNullable<LocalVisit["leftLocation"]>) => {
    setError(null);
    setVisit((v) => v && { ...v, leftLocation });
    outbox.locateDeparture(visit.id, leftLocation);
  };

  const goTo = (key: VisitStepKey) => {
    patch({ step: key });
    window.scrollTo(0, 0);
  };

  // "Guardar reporte": saved on the phone, with or without signal;
  // VisitsOutboxProvider uploads it. The visit's times aren't touched.
  async function save(v: LocalVisit) {
    setBusy(true);
    setError(null);
    try {
      await outbox.saveReport(v.id, reportOf(v), v.leftLocation);
    } catch (e) {
      if (e instanceof PhotoReadError) {
        // It may be the storefront's, taken in the check-in: the report asks for it now.
        setAskStorefront(true);
        setError("No se pudo leer una de las fotos. Vuelve a tomarla e inténtalo de nuevo.");
      } else {
        setError((e as Error).message);
      }
      setBusy(false);
      return;
    }
    navigate("/", {
      replace: true,
      state: { done: "report", name: v.clientName, queued: !online } satisfies DoneState,
    });
  }

  // Never silently disabled: a tap with something missing says what.
  function next() {
    const problem = visitStepProblem(step.key, visit!, context);
    if (problem) setError(problem);
    else if (isLast) void save(visit!);
    else goTo(steps[stepIndex + 1].key);
  }

  return (
    <WizardFrame
      title="Reporte de la visita"
      detail={visit.clientName}
      closeLabel="Salir (tu avance se guarda)"
      stepIndex={stepIndex}
      stepCount={steps.length}
      heading={step.title}
      hint={step.hint}
      error={error}
      busy={busy}
      saveLabel="Guardar reporte"
      onBack={stepIndex > 0 ? () => goTo(steps[stepIndex - 1].key) : undefined}
      onNext={next}
    >
      {step.key === "location" && <LocationStep value={visit.leftLocation} onChange={locate} />}

      {step.key === "storefront" && (
        <PhotoCapture
          alt="Fachada del negocio"
          label="Tomar foto de la fachada"
          value={visit.photos.storefront}
          onChange={(storefront) => patch({ photos: { ...visit.photos, storefront } })}
        />
      )}

      {step.key === "contact" && (
        <ContactStep
          value={visit.contact}
          card={visit.photos.card}
          onChange={(contact) => patch({ contact })}
          onCard={(card) => patch({ photos: { ...visit.photos, card } })}
        />
      )}

      {step.key === "result" && <ResultStep value={visit} onChange={patch} />}

      {step.key === "next" && visit.result && visit.result !== "no_interesado" && (
        <NextStep
          result={visit.result}
          visitDay={context.visitDay}
          value={visit}
          onChange={patch}
        />
      )}

      {step.key === "finish" && (
        <FinishStep
          draft={visit}
          client={visit}
          arrivedAt={visit.arrivedAt}
          leftAt={visit.leftAt}
          leftLocation={visit.leftLocation}
          askStorefront={askStorefront}
          onEdit={goTo}
        />
      )}
    </WizardFrame>
  );
}
