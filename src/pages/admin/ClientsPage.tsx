import { useQuery } from "convex/react";
import { useMemo } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import { normalizeKey } from "../../../convex/lib/text";
import { ClientStatusBadge } from "../../components/ClientStatusBadge";
import { CenteredSpinner } from "../../components/Spinner";
import {
  CLIENT_STATUS_META,
  CLIENT_STATUSES,
  clientStatus,
  clientStatusStyle,
  countClientStatuses,
  isClientStatus,
} from "../../lib/clientStatus";
import { formatDay, formatShort, isoDate, shiftDays } from "../../lib/dates";
import { NOTIFY_LABEL } from "../../lib/payment";
import { useNow } from "../../lib/useNow";
import base from "./DeliveriesPage.module.css";
import styles from "./ListPage.module.css";

const days = (n: number) => (n === 1 ? "1 día" : `${n} días`);

/** How far back the shortcut to a client's deliveries or visits looks. */
const SHORTCUT_DAYS = 365;

/**
 * The company's clients and prospects, with how active each one is. A row
 * opens the client's page, where everything about it is seen and changed.
 */
export function ClientsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const clients = useQuery(api.clients.listAdmin);
  const lastVisits = useQuery(api.clients.lastVisits);
  // A client becomes inactive by the clock alone.
  const now = useNow();

  const search = params.get("q") ?? "";
  const statusParam = params.get("tipo");
  const selected = isClientStatus(statusParam) ? statusParam : null;

  const update = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );

  const visitedAt = useMemo(
    () => new Map(lastVisits?.map((visit) => [visit.clientId, visit.lastVisitAt])),
    [lastVisits],
  );

  const { counts, rows } = useMemo(() => {
    const key = normalizeKey(search);
    const matching = (clients ?? [])
      .filter(
        (c) =>
          !key ||
          normalizeKey(c.name).includes(key) ||
          normalizeKey(c.contactName ?? "").includes(key),
      )
      .map((c) => ({ ...c, status: clientStatus(c, now) }));
    return {
      counts: countClientStatuses(matching.map((c) => c.status)),
      rows: selected ? matching.filter((c) => c.status === selected) : matching,
    };
  }, [clients, search, selected, now]);

  if (clients === undefined) return <CenteredSpinner />;

  const today = isoDate();
  const thisYear = today.slice(0, 4);
  // With its time while it is recent; with its year once that is what matters.
  const when = (ms: number) => (isoDate(ms).startsWith(thisYear) ? formatShort(ms) : formatDay(ms));
  // The last year, or back to the last one if it is older: the list never opens empty.
  const since = (lastAt: number) => {
    const yearAgo = shiftDays(today, -SHORTCUT_DAYS);
    const last = isoDate(lastAt);
    return last < yearAgo ? last : yearAgo;
  };

  const open = (id: string) =>
    navigate(`/clientes/${id}`, {
      state: { from: location.pathname + location.search },
    });

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <div>
          <h1>Clientes</h1>
          <p>
            Se agregan solos: cuando un chofer registra una entrega a un nombre nuevo o un vendedor
            reporta una visita a un prospecto. Abre un cliente para ver y editar sus datos.
          </p>
        </div>
        <input
          className={`input ${styles.searchBox}`}
          type="search"
          placeholder="Buscar cliente o contacto"
          value={search}
          onChange={(e) => update("q", e.target.value)}
        />
      </div>

      <div
        className={`${base.chips} ${styles.typeChips}`}
        role="group"
        aria-label="Filtrar por tipo de cliente"
      >
        <button
          type="button"
          className={`${base.chip} ${base.chipAll} ${selected === null ? base.chipActive : ""}`}
          onClick={() => update("tipo", null)}
          aria-pressed={selected === null}
        >
          <strong>{counts.all}</strong>
          <span>Todos</span>
        </button>
        {CLIENT_STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            className={`${base.chip} ${selected === status ? base.chipActive : ""}`}
            style={clientStatusStyle(status)}
            title={CLIENT_STATUS_META[status].help}
            onClick={() => update("tipo", selected === status ? null : status)}
            aria-pressed={selected === status}
          >
            <strong>{counts[status]}</strong>
            <span>{CLIENT_STATUS_META[status].chip}</span>
          </button>
        ))}
      </div>

      <section className={`card ${styles.tableCard}`}>
        {rows.length === 0 ? (
          <div className={styles.empty}>
            {clients.length === 0 ? "Aún no hay clientes." : "Ningún cliente coincide."}
          </div>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Cliente</th>
                <th>Tipo</th>
                <th className={styles.num}>Entregas</th>
                <th className={styles.hideMobile}>Última entrega</th>
                <th className={styles.hideMobile}>Última visita</th>
                <th className={styles.hideMobile}>Recordatorios de pago</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((client) => {
                const lastVisitAt = visitedAt.get(client._id);
                return (
                  <tr
                    key={client._id}
                    className={styles.clickable}
                    tabIndex={0}
                    title="Abrir el cliente"
                    onClick={() => open(client._id)}
                    // Not for Enter on the shortcut inside the row, which is its own link.
                    onKeyDown={(e) =>
                      e.key === "Enter" && e.target === e.currentTarget && open(client._id)
                    }
                  >
                    <td>
                      <strong>{client.name}</strong>
                      {client.contactName && (
                        <span className={styles.sub}>{client.contactName}</span>
                      )}
                    </td>
                    <td>
                      <ClientStatusBadge status={client.status} />
                    </td>
                    <td className={styles.num}>{client.deliveryCount}</td>
                    <td className={`${styles.muted} ${styles.hideMobile}`}>
                      {client.lastDeliveryAt !== null ? when(client.lastDeliveryAt) : "—"}
                    </td>
                    <td className={`${styles.muted} ${styles.hideMobile}`}>
                      {lastVisits === undefined
                        ? "…"
                        : lastVisitAt !== undefined
                          ? when(lastVisitAt)
                          : "—"}
                    </td>
                    <td className={styles.hideMobile}>
                      {client.notifyBy ? (
                        <>
                          {NOTIFY_LABEL[client.notifyBy]}
                          {client.creditDays !== null && (
                            <span className={styles.muted}> · {days(client.creditDays)}</span>
                          )}
                        </>
                      ) : (
                        <span className={styles.muted}>
                          {client.creditDays !== null
                            ? `Sin avisos · ${days(client.creditDays)}`
                            : "—"}
                        </span>
                      )}
                    </td>
                    <td>
                      <div className={styles.actions}>
                        {/* What there is to see of it: a prospect has no deliveries yet. */}
                        {client.lastDeliveryAt !== null ? (
                          <Link
                            className="btn btn-ghost"
                            to={`/entregas?cliente=${client._id}&desde=${since(client.lastDeliveryAt)}&hasta=${today}`}
                            title="Ver sus entregas del último año"
                            onClick={(e) => e.stopPropagation()}
                          >
                            Entregas
                          </Link>
                        ) : (
                          lastVisitAt !== undefined && (
                            <Link
                              className="btn btn-ghost"
                              to={`/visitas?cliente=${client._id}&desde=${since(lastVisitAt)}&hasta=${today}`}
                              title="Ver sus visitas del último año"
                              onClick={(e) => e.stopPropagation()}
                            >
                              Visitas
                            </Link>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
