import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import type { Id } from "../../../convex/_generated/dataModel";
import { normalizeKey } from "../../../convex/lib/text";
import { ClientCombobox } from "../../components/ClientCombobox";
import { CloseIcon } from "../../components/Icons";
import { FullScreenSpinner, Spinner } from "../../components/Spinner";
import { canArrive } from "../../lib/localVisit";
import { useOnline } from "../../lib/useOnline";
import { withPendingProspects, type VisitClientList } from "../../lib/useVisitClientList";
import { useVisitsOutbox } from "../../lib/VisitsOutboxProvider";
import {
  CHECK_IN_STEPS,
  checkInStepProblem,
  confirmedCheckIn,
  visitTypeFor,
  type CheckInDraft,
  type CheckInStepKey,
} from "../../lib/visitSteps";
import frame from "../driver/NewDeliveryWizard.module.css";
import { ArrivalLocationStep, ConfirmArrivalStep } from "./steps";
import styles from "./steps.module.css";

/**
 * "Nueva visita": the check-in on arriving. Who they're visiting, where the
 * phone says they are, and "Empezar visita", which is when the visit starts.
 * Nothing is saved before that: closing it leaves no trace.
 */
export function CheckInWizard({ clients }: { clients: VisitClientList | undefined }) {
  const navigate = useNavigate();
  const online = useOnline();
  const outbox = useVisitsOutbox()!;
  const { active, waiting } = outbox;

  // Set when they tapped "Registrar visita" on a stop of their route: the
  // client is already chosen, so it starts at the next step.
  const routeClient = (
    useLocation().state as { client?: { clientId: Id<"clients">; clientName: string } } | null
  )?.client;

  const [draft, setDraft] = useState<CheckInDraft>(routeClient ?? { clientName: "" });
  const [stepKey, setStepKey] = useState<CheckInStepKey>(routeClient ? "location" : "client");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clientOptions = useMemo(
    () => withPendingProspects(clients, active ? [...waiting, active] : waiting),
    [clients, waiting, active],
  );

  // A client that came from a route stop has no type yet: it is set once the
  // list knows them (right away, unless the list isn't on the phone yet).
  useEffect(() => {
    if (!draft.clientId || draft.type) return;
    const client = clientOptions?.find((c) => c._id === draft.clientId);
    if (client) setDraft((d) => ({ ...d, type: visitTypeFor(client, Date.now()) }));
  }, [draft.clientId, draft.type, clientOptions]);

  if (!outbox.loaded) return <FullScreenSpinner />;
  // There is a visit to finish first. Not while confirming: by then the new one is the active one.
  if (!busy && !canArrive(active)) return <Navigate to="/" replace />;

  const stepIndex = CHECK_IN_STEPS.findIndex((s) => s.key === stepKey);
  const step = CHECK_IN_STEPS[stepIndex];
  const isLast = stepIndex === CHECK_IN_STEPS.length - 1;

  const patch = (changes: Partial<CheckInDraft>) => {
    setError(null);
    setDraft((d) => ({ ...d, ...changes }));
  };

  const goTo = (key: CheckInStepKey) => {
    setError(null);
    setStepKey(key);
    window.scrollTo(0, 0);
  };

  async function confirm() {
    setBusy(true);
    setError(null);
    let started: boolean;
    try {
      started = await outbox.arrive(confirmedCheckIn(draft));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      return;
    }
    navigate("/", { replace: true, state: started ? { arrived: draft.clientName } : null });
  }

  // Never silently disabled: a tap with something missing says what.
  function next() {
    const now = Date.now();
    if (!isLast) {
      const problem = checkInStepProblem(step.key, draft, now);
      if (problem) setError(problem);
      else goTo(CHECK_IN_STEPS[stepIndex + 1].key);
      return;
    }
    const clientProblem = checkInStepProblem("client", draft, now);
    if (clientProblem) {
      setError(clientProblem);
    } else if (checkInStepProblem("location", draft, now)) {
      // They took their time: where they were then isn't where they confirm from.
      patch({ location: undefined, locatedAt: undefined });
      goTo("location");
    } else {
      void confirm();
    }
  }

  return (
    <div className={frame.wizard}>
      <header className={frame.header}>
        <div className={frame.headerRow}>
          <Link to="/" className={frame.close} aria-label="Cancelar (no se guarda nada)">
            <CloseIcon size={22} />
          </Link>
          <div className={frame.headerText}>
            <strong>Nueva visita</strong>
            <span>
              Paso {stepIndex + 1} de {CHECK_IN_STEPS.length}
            </span>
          </div>
        </div>
        <div className={frame.progress}>
          <div style={{ width: `${((stepIndex + 1) / CHECK_IN_STEPS.length) * 100}%` }} />
        </div>
      </header>

      <main className={frame.body}>
        <h1 className={frame.title}>{step.title}</h1>
        {step.hint && <p className={frame.hint}>{step.hint}</p>}

        {step.key === "client" && (
          <div className={styles.fields}>
            <ClientCombobox
              clients={clientOptions}
              offline={!online}
              newHint="Prospecto nuevo · se guardará en la lista de clientes"
              value={{ clientId: draft.clientId, clientName: draft.clientName }}
              onChange={(v) => {
                const key = normalizeKey(v.clientName);
                const client = clientOptions?.find((c) =>
                  v.clientId ? c._id === v.clientId : normalizeKey(c.name) === key,
                );
                patch({
                  clientId: v.clientId,
                  clientName: v.clientName,
                  // Not theirs to choose: it follows from what is known of the client.
                  type: v.clientName ? visitTypeFor(client, Date.now()) : undefined,
                });
              }}
            />
          </div>
        )}

        {step.key === "location" && (
          <ArrivalLocationStep
            value={draft.location}
            onChange={(location) => patch({ location, locatedAt: Date.now() })}
          />
        )}

        {step.key === "confirm" && (
          <ConfirmArrivalStep draft={draft} onEdit={goTo} />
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
            onClick={() => goTo(CHECK_IN_STEPS[stepIndex - 1].key)}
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
              "Empezar visita"
            )
          ) : (
            "Siguiente"
          )}
        </button>
      </footer>
    </div>
  );
}
