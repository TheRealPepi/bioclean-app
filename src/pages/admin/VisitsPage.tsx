import { useQuery } from "convex/react";
import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import { normalizeKey } from "../../../convex/lib/text";
import { CountChips } from "../../components/CountChips";
import { CenteredSpinner } from "../../components/Spinner";
import { VisitOutcomeBadge } from "../../components/VisitResultBadge";
import { DAY_MS, formatDay, formatShort, isoDate, startOfDay } from "../../lib/dates";
import { useKeepPrevious } from "../../lib/useKeepPrevious";
import { useNow } from "../../lib/useNow";
import { useParamUpdater } from "../../lib/useParamUpdater";
import {
  countVisitResults,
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
  visitOutcome,
  visitResultStyle,
  visitStatus,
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
  const [params, update] = useParamUpdater();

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

  const [lo, hi] = from <= to ? [from, to] : [to, from];
  // The previous results stay on screen while a new date range loads.
  const visits = useKeepPrevious(
    useQuery(api.visits.list, {
      from: startOfDay(lo),
      to: startOfDay(hi) + DAY_MS,
      // Asked of the server: a client's visits of a whole year are few, the
      // company's may be more than the list brings.
      ...(clientId ? { clientId } : {}),
    }),
  );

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
    return {
      counts: countVisitResults(matching),
      rows: result ? matching.filter((v) => visitOutcome(v) === result) : matching,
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

      <CountChips
        label="Filtrar por resultado"
        allLabel="Todas"
        total={counts.all}
        options={VISIT_RESULTS.map((r) => ({
          key: r,
          label: VISIT_RESULT_META[r].label,
          count: counts[r],
          style: visitResultStyle(r),
        }))}
        selected={result}
        onSelect={(r) => update("resultado", r)}
      />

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
          <table className={`${base.table} ${styles.visits}`}>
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
                  <td className={base.date}>{formatShort(v.arrivedAt)}</td>
                  <td className={base.client}>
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
                    <VisitOutcomeBadge visit={v} now={now} />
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
