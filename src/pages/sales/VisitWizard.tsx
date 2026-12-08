import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { CloseIcon } from "../../components/Icons";
import { PhotoCapture } from "../../components/PhotoCapture";
import { FullScreenSpinner, Spinner } from "../../components/Spinner";
import { isoDate } from "../../lib/dates";
import { hasDeparted, isActive, listLocalVisits, type LocalVisit, type ReportDraft } from "../../lib/localVisit";
import type { Me } from "../../lib/me";
import { PhotoReadError } from "../../lib/outbox";
import { useOnline } from "../../lib/useOnline";
import { useVisitsOutbox } from "../../lib/VisitsOutboxProvider";
import { visitStepProblem, visitSteps, type VisitStepKey } from "../../lib/visitSteps";
import frame from "../driver/NewDeliveryWizard.module.css";
import { ContactStep, FinishStep, NextStep, ResultStep } from "./steps";

/** The report is filled in once the visit ended ("Terminar visita"), and only until it is saved. */
const canReport = (visit: LocalVisit | undefined): visit is LocalVisit =>
  visit !== undefined && hasDeparted(visit) && visit.reportSavedAt === undefined;

/**
 * The report of the visit they just ended: who they saw and how it went.
 * "Terminar visita" opens it, with the visit's times already settled: however
 * long it takes to fill in, saving it changes neither.
 */
export function VisitWizard({ me }: { me: Me }) {
  const navigate = useNavigate();
  const online = useOnline();
  const outbox = useVisitsOutbox()!;

  // The visit as it is on the phone when the wizard opens, read from there and
  // not from what the home screen last saw: the report may have been edited
  // since. `null` when there is none to report.
  const [visit, setVisit] = useState<LocalVisit | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void listLocalVisits(me._id)
      .then((all) => all.find(isActive))
      .catch(() => undefined)
      .then((active) => setVisit(canReport(active) ? active : null));
  }, [me._id]);

  if (visit === undefined) return <FullScreenSpinner />;
  if (visit === null) return <Navigate to="/" replace />;

  const steps = visitSteps(visit);
  const found = steps.findIndex((s) => s.key === visit.step);
  const stepIndex = found === -1 ? 0 : found;
  const step = steps[stepIndex];
  const isLast = stepIndex === steps.length - 1;
  const context = {
    phoneCountryCode: me.company.phoneCountryCode,
    visitDay: isoDate(visit.arrivedAt),
  };

  // Kept on the phone as it is typed: they can close the app and come back to it.
  const patch = (changes: Partial<ReportDraft>) => {
    setError(null);
    setVisit((v) => v && { ...v, ...changes });
    outbox.patchReport(visit.id, changes);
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
      await outbox.saveReport(v.id, {
        step: v.step,
        photos: v.photos,
        contact: v.contact,
        result: v.result,
        orderAmount: v.orderAmount,
        rejectionReason: v.rejectionReason,
        nextStep: v.nextStep,
        followUpOn: v.followUpOn,
      });
    } catch (e) {
      setError(
        e instanceof PhotoReadError
          ? "No se pudo leer una de las fotos. Vuelve a tomarla e inténtalo de nuevo."
          : (e as Error).message,
      );
      setBusy(false);
      return;
    }
    navigate("/", { replace: true, state: { saved: v.clientName, queued: !online } });
  }

  // Never silently disabled: a tap with something missing says what.
  function next() {
    const problem = visitStepProblem(step.key, visit!, context);
    if (problem) setError(problem);
    else if (isLast) void save(visit!);
    else goTo(steps[stepIndex + 1].key);
  }

  return (
    <div className={frame.wizard}>
      <header className={frame.header}>
        <div className={frame.headerRow}>
          <Link to="/" className={frame.close} aria-label="Salir (tu avance se guarda)">
            <CloseIcon size={22} />
          </Link>
          <div className={frame.headerText}>
            <strong>Reporte de la visita</strong>
            <span>
              {visit.clientName && `${visit.clientName} · `}Paso {stepIndex + 1} de {steps.length}
            </span>
          </div>
        </div>
        <div className={frame.progress}>
          <div style={{ width: `${((stepIndex + 1) / steps.length) * 100}%` }} />
        </div>
      </header>

      <main className={frame.body}>
        <h1 className={frame.title}>{step.title}</h1>
        {step.hint && <p className={frame.hint}>{step.hint}</p>}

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
            onEdit={goTo}
          />
        )}

        {error && (
          <p className={frame.error} role="alert">
            {error}
          </p>
        )}
      </main>

      <footer className={frame.footer}>
        {stepIndex > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-lg"
            onClick={() => goTo(steps[stepIndex - 1].key)}
            disabled={busy}
          >
            Atrás
          </button>
        )}
        <button
          type="button"
          className={`btn btn-primary btn-lg ${frame.next}`}
          onClick={next}
          disabled={busy}
        >
          {isLast ? (
            busy ? (
              <>
                <Spinner size={20} light /> Guardando…
              </>
            ) : (
              "Guardar reporte"
            )
          ) : (
            "Siguiente"
          )}
        </button>
      </footer>
    </div>
  );
}
