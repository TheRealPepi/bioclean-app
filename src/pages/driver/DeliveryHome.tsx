import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import { WaitingItem, WaitingSection } from "../../components/FieldHome";
import styles from "../../components/FieldHome.module.css";
import { PlusIcon } from "../../components/Icons";
import { RouteCard, type RouteStop } from "../../components/RouteCard";
import { CenteredSpinner } from "../../components/Spinner";
import { StatusBadge } from "../../components/StatusBadge";
import { formatShort, formatTime, isoDate, startOfDay } from "../../lib/dates";
import { clearDraft, draftHasContent, loadDraft, type Draft } from "../../lib/draft";
import type { Me } from "../../lib/me";
import { invoiceLabel } from "../../lib/outbox";
import { useOutbox } from "../../lib/OutboxProvider";
import type { MyRoute } from "../../lib/routes";
import { useCachedQuery } from "../../lib/useCachedQuery";
import { useOnline } from "../../lib/useOnline";

// The deliveries' share of the phone app's home screen (`FieldHomePage`), for
// who delivers. Each part reads the deliveries waiting on the phone itself.

/** The delivery they left halfway, to go on with or to discard. */
export function DeliveryDraftCard({ me }: { me: Me }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    void loadDraft(me._id).then((d) => setDraft(d && draftHasContent(d) ? d : null));
  }, [me._id]);

  if (!draft) return null;
  return (
    <div className={styles.draft}>
      <div>
        <strong>Tienes una entrega sin terminar</strong>
        <span>{draft.clientName || "Sin cliente todavía"}</span>
      </div>
      <div className={styles.draftActions}>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => void clearDraft(me._id).then(() => setDraft(null))}
        >
          Descartar
        </button>
        <Link to="/nueva" className="btn btn-primary">
          Continuar
        </Link>
      </div>
    </div>
  );
}

/** A route of deliveries the office planned for them. `named` says so in its title. */
export function DeliveryRouteCard({
  me,
  route,
  named,
}: {
  me: Me;
  route: MyRoute;
  named?: boolean;
}) {
  const navigate = useNavigate();
  const outbox = useOutbox()!;

  async function registerStop(stop: RouteStop) {
    // Read when they tap: the card above may have discarded it meanwhile.
    const saved = await loadDraft(me._id);
    const draft = saved && draftHasContent(saved) ? saved : null;
    if (draft && draft.clientId !== stop.clientId) {
      const unfinished = draft.clientName ? ` de ${draft.clientName}` : "";
      if (
        !confirm(
          `Tienes una entrega sin terminar${unfinished}. ¿Descartarla y registrar la de ${stop.clientName}?`,
        )
      ) {
        return;
      }
      await clearDraft(me._id);
    }
    navigate("/nueva", {
      state: { client: { clientId: stop.clientId, clientName: stop.clientName } },
    });
  }

  return (
    <RouteCard
      route={route}
      named={named}
      waiting={outbox.items.map((item) => ({
        clientId: item.clientId,
        clientName: item.clientName,
        at: item.deliveredAt,
      }))}
      onRegister={(stop) => void registerStop(stop)}
    />
  );
}

/** The deliveries saved on the phone that haven't reached the server. */
export function DeliveriesWaiting({ title }: { title?: string }) {
  const online = useOnline();
  const outbox = useOutbox()!;
  const today = isoDate();
  const waiting = outbox.items;

  return (
    <WaitingSection
      title={title}
      count={waiting.length}
      online={online}
      uploading={outbox.uploadingId !== null}
      hasFailed={waiting.some((i) => i.error)}
      onSync={outbox.syncNow}
    >
      {waiting.map((item) => (
        <WaitingItem
          key={item.id}
          title={item.clientName}
          detail={`${invoiceLabel(item)} · ${
            isoDate(item.deliveredAt) === today
              ? formatTime(item.deliveredAt)
              : formatShort(item.deliveredAt)
          }`}
          uploading={outbox.uploadingId === item.id}
          error={item.error}
        />
      ))}
    </WaitingSection>
  );
}

/** "Entregas de hoy": the ones the server already has. */
export function TodaysDeliveries({ me }: { me: Me }) {
  const online = useOnline();
  const waiting = useOutbox()!.items;
  const today = isoDate();
  const deliveries = useCachedQuery(
    api.deliveries.listMine,
    { since: startOfDay(today) },
    `listMine:${me._id}:${today}`,
  );

  return (
    <>
      <h2 className={styles.sectionTitle}>
        Entregas de hoy{deliveries ? ` · ${deliveries.length}` : ""}
      </h2>

      {deliveries === undefined ? (
        online ? (
          <CenteredSpinner />
        ) : (
          <div className={`card ${styles.empty}`}>
            <p>Sin señal. La lista aparecerá cuando vuelva la conexión.</p>
          </div>
        )
      ) : deliveries.length === 0 ? (
        <div className={`card ${styles.empty}`}>
          {waiting.length > 0 ? (
            <p>Aún no se sube ninguna entrega de hoy.</p>
          ) : (
            <>
              <p>Aún no registras entregas hoy.</p>
              <p>
                Toca <strong>Nueva entrega</strong> para empezar.
              </p>
            </>
          )}
        </div>
      ) : (
        <ul className={styles.list}>
          {deliveries.map((d) => (
            <li key={d._id}>
              <Link to={`/entregas/${d._id}`} className={`card ${styles.item}`}>
                <strong>{d.clientName}</strong>
                <div className={styles.itemMeta}>
                  <span>
                    {d.invoiceNumber} · {formatTime(d.deliveredAt)}
                  </span>
                  <StatusBadge status={d.status} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function NewDeliveryButton() {
  return (
    <Link to="/nueva" className={styles.fab}>
      <PlusIcon size={24} strokeWidth={2.5} />
      Nueva entrega
    </Link>
  );
}
