import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import { InstallBanner } from "../../components/InstallBanner";
import { ClientListInfo, WaitingItem, WaitingSection } from "../../components/FieldHome";
import styles from "../../components/FieldHome.module.css";
import { CheckIcon, PlusIcon } from "../../components/Icons";
import { RouteCard, type RouteStop } from "../../components/RouteCard";
import { CenteredSpinner } from "../../components/Spinner";
import { StatusBadge } from "../../components/StatusBadge";
import { formatLongDate, formatShort, formatTime, isoDate, startOfDay } from "../../lib/dates";
import { clearDraft, draftHasContent, loadDraft, type Draft } from "../../lib/draft";
import type { Me } from "../../lib/me";
import { invoiceLabel } from "../../lib/outbox";
import { useOutbox } from "../../lib/OutboxProvider";
import { useCachedQuery } from "../../lib/useCachedQuery";
import type { ClientListState } from "../../lib/useClientList";
import { useNow } from "../../lib/useNow";
import { useOnline } from "../../lib/useOnline";
import type { Vehicle } from "../../lib/useVehicleList";

type SavedToast = { saved: string; queued?: boolean };

/** "12 clientes y 2 vehículos disponibles sin señal": what the driver has on the phone. */
function onPhone(clients: number, vehicleCount: number | undefined): string {
  const vehicles =
    vehicleCount ? ` y ${vehicleCount} ${vehicleCount === 1 ? "vehículo" : "vehículos"}` : "";
  return `${clients} ${clients === 1 ? "cliente" : "clientes"}${vehicles} ${clients === 1 && !vehicles ? "disponible" : "disponibles"} sin señal`;
}

export function DriverHomePage({
  me,
  clientList,
  vehicles,
}: {
  me: Me;
  clientList: ClientListState;
  vehicles: Vehicle[] | undefined;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const online = useOnline();
  const outbox = useOutbox()!;
  const today = isoDate();
  const deliveries = useCachedQuery(
    api.deliveries.listMine,
    { since: startOfDay(today) },
    `listMine:${me._id}:${today}`,
  );

  const [draft, setDraft] = useState<Draft | null>(null);
  useEffect(() => {
    void loadDraft(me._id).then((d) => setDraft(d && draftHasContent(d) ? d : null));
  }, [me._id]);

  // Confirmation toast after saving a delivery.
  const [saved, setSaved] = useState<SavedToast | null>(
    (location.state as SavedToast | null)?.saved ? (location.state as SavedToast) : null,
  );
  useEffect(() => {
    if (!saved) return;
    navigate(".", { replace: true, state: null });
    const timer = setTimeout(() => setSaved(null), saved.queued ? 6000 : 4000);
    return () => clearTimeout(timer);
  }, [saved, navigate]);

  const waiting = outbox.items;
  const hasFailed = waiting.some((i) => i.error);

  // Routes the office planned for this driver. Kept on the phone, and hidden
  // here once they expire (the server can't watch the clock).
  const now = useNow();
  const routes = useCachedQuery(api.routes.listMine, {}, `routes:${me._id}`);
  const activeRoutes = (routes ?? []).filter((r) => r.expiresAt > now);

  async function registerStop(stop: RouteStop) {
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
    <div className={styles.page}>
      <div className={styles.greeting}>
        <h1>Hola, {me.name.split(" ")[0]}</h1>
        <p>{formatLongDate(Date.now())}</p>
        <ClientListInfo
          count={clientList.clients?.length}
          syncedAt={clientList.syncedAt}
          online={online}
          today={today}
          describe={(count) => onPhone(count, vehicles?.length)}
        />
      </div>

      <InstallBanner />

      {draft && (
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
      )}

      {activeRoutes.map((route) => (
        <RouteCard
          key={route._id}
          route={route}
          waiting={waiting.map((item) => ({
            clientId: item.clientId,
            clientName: item.clientName,
            at: item.deliveredAt,
          }))}
          onRegister={(stop) => void registerStop(stop)}
        />
      ))}

      <WaitingSection
        count={waiting.length}
        online={online}
        uploading={outbox.uploadingId !== null}
        hasFailed={hasFailed}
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

      <Link to="/nueva" className={styles.fab}>
        <PlusIcon size={24} strokeWidth={2.5} />
        Nueva entrega
      </Link>

      {saved && (
        <div className={styles.toast} role="status">
          <CheckIcon size={20} />
          {saved.queued
            ? "Guardada en el teléfono · se subirá cuando haya señal"
            : `Entrega guardada · ${saved.saved}`}
        </div>
      )}
    </div>
  );
}
