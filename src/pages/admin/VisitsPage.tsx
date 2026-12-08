import { useQuery } from "convex/react";
import { useMemo, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import { normalizeKey } from "../../../convex/lib/text";
import { CenteredSpinner } from "../../components/Spinner";
import { VisitResultBadge, VisitStatusBadge } from "../../components/VisitResultBadge";
import { DAY_MS, formatDay, formatShort, isoDate, startOfDay } from "../../lib/dates";
import { useNow } from "../../lib/useNow";
import {
  formatAmount,
  isVisitResult,
  isVisitStatus,
  isVisitType,
  VISIT_RESULT_META,
  VISIT_RESULTS,
  VISIT_STATUS_META,
  VISIT_STATUSES,
  VISIT_TYPE_LABEL,
  VISIT_TYPES,
  visitDurationLabel,
  visitResultStyle,
  visitStatus,
  type VisitResult,
} from "../../lib/visit";
import base from "./DeliveriesPage.module.css";
import styles from "./VisitsPage.module.css";

/**
 * The salespeople's visits: a table filtered by dates, salesperson, type,
 * how far along they are and result. A visit is here from the moment the
 * salesperson arrives, so it also shows who is where right now.
 */
export function VisitsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();

  const today = isoDate();
  const from = params.get("desde") || today;
  const to = params.get("hasta") || today;
  const salespersonId = params.get("vendedor") ?? "";
  const clientId = params.get("cliente") ?? "";
  const search = params.get("q") ?? "";
  const typeParam = params.get("tipo");
  const type = isVisitType(typeParam) ? typeParam : null;
  const resultParam = params.get("resultado");
  const result = isVisitResult(resultParam) ? resultParam : null;
  const statusParam = params.get("estado");
  const status = isVisitStatus(statusParam) ? statusParam : null;
  // A visit goes from "en visita" to "sin reporte" by the clock alone.
  const now = useNow();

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

  const [lo, hi] = from <= to ? [from, to] : [to, from];
  const loaded = useQuery(api.visits.list, {
    from: startOfDay(lo),
    to: startOfDay(hi) + DAY_MS,
    // Asked of the server: a client's visits of a whole year are few, the
    // company's may be more than the list brings.
    ...(clientId ? { clientId } : {}),
  });
  // Keep showing the previous results while a new date range loads.
  const lastLoaded = useRef(loaded);
  if (loaded !== undefined) lastLoaded.current = loaded;
  const visits = loaded ?? lastLoaded.current;

  const salespeople = useQuery(api.users.listSalespeople);

  // Whoever is a salesperson today, plus whoever made one of these visits.
  const salespersonOptions = useMemo(() => {
    const names = new Map<string, string>();
    salespeople?.forEach((s) => names.set(s._id, s.name));
    visits?.forEach((v) => names.has(v.salespersonId) || names.set(v.salespersonId, v.salespersonName));
    return [...names].sort((a, b) => a[1].localeCompare(b[1], "es"));
  }, [salespeople, visits]);

  // Clients and prospects alike: both get visits.
  const clients = useQuery(api.clients.listAdmin);

  const { counts, rows } = useMemo(() => {
    const key = normalizeKey(search);
    const matching = (visits ?? []).filter(
      (v) =>
        (!salespersonId || v.salespersonId === salespersonId) &&
        // Also here: the previous results stay on screen while the client's load.
        (!clientId || v.clientId === clientId) &&
        (!type || v.type === type) &&
        (!status || visitStatus(v, now) === status) &&
        (!key ||
          normalizeKey(v.clientName ?? "").includes(key) ||
          normalizeKey(v.contactName ?? "").includes(key)),
    );
    // How it ended, for the visits that did: one without its report, or
    // discarded, counts in none.
    const ended = (v: (typeof matching)[number]) => (v.discardedAt === null ? v.result : null);
    const counts = Object.fromEntries(VISIT_RESULTS.map((r) => [r, 0])) as Record<VisitResult, number>;
    matching.forEach((v) => {
      const r = ended(v);
      if (r) counts[r]++;
    });
    return {
      counts: { ...counts, all: matching.length },
      rows: result ? matching.filter((v) => ended(v) === result) : matching,
    };
  }, [visits, salespersonId, clientId, type, status, search, result, now]);

  const openVisit = (id: string) =>
    navigate(`/visitas/${id}`, { state: { from: location.pathname + location.search } });

  return (
    <div className={base.page}>
      <section className={`card ${base.filters} ${base.filtersVisits}`}>
        <label>
          <span className="label">Desde</span>
          <input
            className="input"
            type="date"
            value={from}
            max={today}
            onChange={(e) => update("desde", e.target.value)}
          />
        </label>
        <label>
          <span className="label">Hasta</span>
          <input
            className="input"
            type="date"
            value={to}
            max={today}
            onChange={(e) => update("hasta", e.target.value)}
          />
        </label>
        <label>
          <span className="label">Vendedor</span>
          <select
            className="input"
            value={salespersonId}
            onChange={(e) => update("vendedor", e.target.value)}
          >
            <option value="">Todos</option>
            {salespersonOptions.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Cliente</span>
          <select
            className="input"
            value={clientId}
            onChange={(e) => update("cliente", e.target.value)}
          >
            <option value="">Todos</option>
            {clients?.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
            {clientId && clients && !clients.some((c) => c._id === clientId) && (
              <option value={clientId}>Cliente no encontrado</option>
            )}
          </select>
        </label>
        <label>
          <span className="label">Tipo de visita</span>
          <select
            className="input"
            value={type ?? ""}
            onChange={(e) => update("tipo", e.target.value)}
          >
            <option value="">Todos</option>
            {VISIT_TYPES.map((t) => (
              <option key={t} value={t}>
                {VISIT_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Estado</span>
          <select
            className="input"
            value={status ?? ""}
            onChange={(e) => update("estado", e.target.value)}
          >
            <option value="">Todos</option>
            {VISIT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {VISIT_STATUS_META[s].label}
              </option>
            ))}
          </select>
        </label>
        <label className={base.search}>
          <span className="label">Buscar</span>
          <input
            className="input"
            type="search"
            placeholder="Cliente o contacto"
            value={search}
            onChange={(e) => update("q", e.target.value)}
          />
        </label>
      </section>

      <div className={base.chips} role="group" aria-label="Filtrar por resultado">
        <button
          type="button"
          className={`${base.chip} ${base.chipAll} ${result === null ? base.chipActive : ""}`}
          onClick={() => update("resultado", null)}
          aria-pressed={result === null}
        >
          <strong>{counts.all}</strong>
          <span>Todas</span>
        </button>
        {VISIT_RESULTS.map((r) => (
          <button
            key={r}
            type="button"
            className={`${base.chip} ${result === r ? base.chipActive : ""}`}
            style={visitResultStyle(r)}
            onClick={() => update("resultado", result === r ? null : r)}
            aria-pressed={result === r}
          >
            <strong>{counts[r]}</strong>
            <span>{VISIT_RESULT_META[r].label}</span>
          </button>
        ))}
      </div>

      <div className={base.toolbar}>
        <span className={base.count}>
          {rows.length} {rows.length === 1 ? "visita" : "visitas"}
        </span>
      </div>

      <section className={`card ${base.tableCard}`}>
        {visits === undefined ? (
          <CenteredSpinner />
        ) : rows.length === 0 ? (
          <div className={base.empty}>No hay visitas con estos filtros.</div>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Llegada</th>
                <th>Cliente</th>
                <th>Vendedor</th>
                <th>Tipo</th>
                <th>Duración</th>
                <th>Resultado</th>
                <th>Seguimiento</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((v) => (
                <tr
                  key={v._id}
                  tabIndex={0}
                  onClick={() => openVisit(v._id)}
                  onKeyDown={(e) => e.key === "Enter" && openVisit(v._id)}
                >
                  <td className={styles.date}>{formatShort(v.arrivedAt)}</td>
                  <td className={styles.client}>
                    {v.clientName ?? <span className={styles.none}>Sin cliente</span>}
                    {v.contactName && <span className={styles.sub}>{v.contactName}</span>}
                  </td>
                  <td className={styles.seller}>{v.salespersonName}</td>
                  <td className={styles.type}>
                    {v.type ? VISIT_TYPE_LABEL[v.type] : <span className={styles.none}>—</span>}
                  </td>
                  <td className={styles.duration}>
                    {visitDurationLabel(v, now) || <span className={styles.none}>—</span>}
                  </td>
                  <td className={styles.result}>
                    {/* How it ended, once they said; until then, how far along it is. */}
                    {v.result && v.discardedAt === null ? (
                      <VisitResultBadge result={v.result} />
                    ) : (
                      <VisitStatusBadge status={visitStatus(v, now)} />
                    )}
                    {v.orderAmount !== null && v.discardedAt === null && (
                      <span className={styles.amount}>{formatAmount(v.orderAmount)}</span>
                    )}
                  </td>
                  <td className={styles.followUp}>
                    {v.followUpOn ? (
                      <>
                        {formatDay(startOfDay(v.followUpOn))}
                        {v.nextStep && <span className={styles.sub}>{v.nextStep}</span>}
                      </>
                    ) : (
                      <span className={styles.none}>—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
