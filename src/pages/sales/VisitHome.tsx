import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import { WaitingItem, WaitingSection } from "../../components/FieldHome";
import styles from "../../components/FieldHome.module.css";
import { PlusIcon } from "../../components/Icons";
import { RouteCard } from "../../components/RouteCard";
import { CenteredSpinner } from "../../components/Spinner";
import { VisitOutcomeBadge } from "../../components/VisitResultBadge";
import { formatShort, formatTime, isoDate } from "../../lib/dates";
import { canArrive, hasDeparted, visitIsStale, type LocalVisit } from "../../lib/localVisit";
import type { Me } from "../../lib/me";
import type { MyRoute } from "../../lib/routes";
import { useCachedQuery } from "../../lib/useCachedQuery";
import { useNow } from "../../lib/useNow";
import { useOnline } from "../../lib/useOnline";
import {
  departureUnrecorded,
  formatAmount,
  formatDuration,
  VISIT_TYPE_LABEL,
} from "../../lib/visit";
import { useVisitsOutbox } from "../../lib/VisitsOutboxProvider";
import own from "./VisitHome.module.css";

// The visits' share of the phone app's home screen (`FieldHomePage`), for who
// visits: "Nueva visita" to check in on arriving, the visit they're on with
// its "Terminar visita", and the visits before it. Each part reads the visits
// on the phone itself.

/** The time of something of today, the date of anything older. */
const when = (ms: number, now: number) =>
  isoDate(ms) === isoDate(now) ? formatTime(ms) : formatShort(ms);

/**
 * The visit they're on, with one thing to do: "Terminar visita", which ends
 * it and opens its report. If they then closed the report halfway, what is
 * left is to go back to it. Nothing while they're on none.
 */
export function ActiveVisitCard() {
  const navigate = useNavigate();
  const outbox = useVisitsOutbox()!;
  const { active, refresh } = outbox;
  const now = useNow(30_000);

  // The report is edited without telling the outbox: read it again.
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * One tap: what goes wrong with it is said under the button, never
   * swallowed. Resolves to whether it went through.
   */
  async function run(action: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  /**
   * "Terminar visita": they left at this tap, and what is left is the report,
   * which opens right away. However long that takes, the visit ended here.
   */
  async function finish(visit: LocalVisit) {
    const ended = await run(() =>
      // Open for so long that this tap no longer says when they left.
      visitIsStale(visit, Date.now()) ? outbox.markMissed(visit.id) : outbox.leave(visit.id),
    );
    if (ended && visit.reportSavedAt === undefined) navigate("/visita");
  }

  function cancel(visit: LocalVisit) {
    if (!confirm("¿Cancelar esta visita? La oficina la verá como cancelada.")) return;
    void run(() => outbox.discard(visit.id));
  }

  if (!active) return null;
  const visit = active;

  const departed = hasDeparted(visit);
  const reported = visit.reportSavedAt !== undefined;
  const stale = visitIsStale(visit, now);
  // Something of the report is already there (the storefront photo is the check-in's).
  const started = Boolean(visit.leftLocation || visit.contact.name || visit.result);
  // Only missing in a visit from before the check-in asked who it was with.
  const client = visit.clientName || "Visita";

  let eyebrow = "Visita en curso";
  let sub: string;
  let note: string | null = null;
  if (!departed) {
    sub = `Llegaste ${when(visit.arrivedAt, now)}${stale ? "" : ` · hace ${formatDuration(now - visit.arrivedAt)}`}`;
    if (stale) note = "Lleva más de 12 horas abierta: se guardará sin hora de salida.";
  } else {
    eyebrow = "Falta el reporte";
    sub =
      visit.leftAt !== undefined
        ? `Saliste ${when(visit.leftAt, now)} · duró ${formatDuration(visit.leftAt - visit.arrivedAt)}`
        : `Llegaste ${when(visit.arrivedAt, now)} · salida sin registrar`;
  }

  return (
    <section className={`card ${own.visit} ${departed ? own.visitPending : ""}`}>
      <div>
        <span className={own.eyebrow}>{eyebrow}</span>
        <strong className={own.title}>{client}</strong>
        <span className={own.sub}>{sub}</span>
        {note && <span className={own.sub}>{note}</span>}
      </div>

      {error && (
        <p className={own.error} role="alert">
          {error}
        </p>
      )}

      <div className={own.actions}>
        {departed ? (
          <Link to="/visita" className="btn btn-primary btn-lg">
            {started ? "Continuar reporte" : "Llenar reporte"}
          </Link>
        ) : (
          <button
            type="button"
            className="btn btn-primary btn-lg"
            onClick={() => void finish(visit)}
            disabled={busy}
          >
            Terminar visita
          </button>
        )}
      </div>

      {/* Once the report is saved the visit happened and was told: it can't be cancelled. */}
      {!reported && (
        <div className={own.minor}>
          <button type="button" onClick={() => cancel(visit)} disabled={busy}>
            Cancelar visita
          </button>
        </div>
      )}
    </section>
  );
}

/** A route of visits the office planned for them. `named` says so in its title. */
export function VisitRouteCard({ route, named }: { route: MyRoute; named?: boolean }) {
  const navigate = useNavigate();
  const outbox = useVisitsOutbox()!;
  const { active, waiting } = outbox;

  // The phone's visits that count for a route's stops: not the cancelled ones.
  const onPhone = [...(active ? [active] : []), ...waiting]
    .filter((v) => v.discardedAt === undefined)
    .map((v) => ({
      clientId: v.clientId,
      clientName: v.clientName,
      at: v.arrivedAt,
      ongoing: v === active && !hasDeparted(v),
    }));

  return (
    <RouteCard
      route={route}
      named={named}
      waiting={onPhone}
      // One visit at a time, as with "Nueva visita".
      blocked={
        outbox.loaded && !canArrive(active)
          ? "Termina la visita en curso y su reporte para registrar otra."
          : undefined
      }
      onRegister={(stop) =>
        navigate("/visita/nueva", {
          state: { client: { clientId: stop.clientId, clientName: stop.clientName } },
        })
      }
    />
  );
}

/** The visits saved on the phone that haven't reached the server. */
export function VisitsWaiting({ title }: { title?: string }) {
  const online = useOnline();
  const outbox = useVisitsOutbox()!;
  const { waiting } = outbox;
  const now = useNow(30_000);

  return (
    <WaitingSection
      title={title}
      count={waiting.length}
      online={online}
      uploading={outbox.uploadingId !== null}
      hasFailed={waiting.some((v) => v.error)}
      onSync={outbox.syncNow}
    >
      {waiting.map((visit) => (
        <WaitingItem
          key={visit.id}
          title={visit.clientName || (visit.discardedAt !== undefined ? "Visita cancelada" : "Visita")}
          detail={`${when(visit.arrivedAt, now)}${visit.type ? ` · ${VISIT_TYPE_LABEL[visit.type]}` : ""}`}
          uploading={outbox.uploadingId === visit.id}
          error={visit.error}
        />
      ))}
    </WaitingSection>
  );
}

/** "Mis visitas": the ones the server already has. */
export function MyVisits({ me }: { me: Me }) {
  const online = useOnline();
  const { active, waiting } = useVisitsOutbox()!;
  const now = useNow(30_000);
  const visits = useCachedQuery(api.visits.listMine, {}, `visits:${me._id}`);

  // On the phone they show as the card above or as waiting to upload.
  const shownAbove = new Set([...(active ? [active.id] : []), ...waiting.map((v) => v.id)]);
  const earlier = visits?.filter((v) => !shownAbove.has(v.clientRequestId));

  return (
    <>
      <h2 className={styles.sectionTitle}>Mis visitas</h2>

      {earlier === undefined ? (
        online ? (
          <CenteredSpinner />
        ) : (
          <div className={`card ${styles.empty}`}>
            <p>Sin señal. La lista aparecerá cuando vuelva la conexión.</p>
          </div>
        )
      ) : earlier.length === 0 ? (
        <div className={`card ${styles.empty}`}>
          {active || waiting.length > 0 ? (
            <p>Aquí aparecerán tus visitas terminadas.</p>
          ) : (
            <>
              <p>Aún no registras visitas.</p>
              <p>
                Toca <strong>Nueva visita</strong> al llegar con el cliente.
              </p>
            </>
          )}
        </div>
      ) : (
        <ul className={styles.list}>
          {earlier.map((v) => (
            <li key={v._id}>
              <Link to={`/visitas/${v._id}`} className={`card ${styles.item}`}>
                <strong>{v.clientName ?? "Visita sin cliente"}</strong>
                <div className={styles.itemMeta}>
                  <span>
                    {when(v.arrivedAt, now)}
                    {v.type && ` · ${VISIT_TYPE_LABEL[v.type]}`}
                    {v.orderAmount !== null && ` · ${formatAmount(v.orderAmount)}`}
                    {departureUnrecorded(v, now) && " · salida sin registrar"}
                  </span>
                  <VisitOutcomeBadge visit={v} now={now} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Not before the phone's visits were read, nor while they're on one: one visit at a time. */
export function NewVisitButton() {
  const outbox = useVisitsOutbox()!;
  if (!outbox.loaded || !canArrive(outbox.active)) return null;
  return (
    <Link to="/visita/nueva" className={styles.fab}>
      <PlusIcon size={24} strokeWidth={2.5} />
      Nueva visita
    </Link>
  );
}
