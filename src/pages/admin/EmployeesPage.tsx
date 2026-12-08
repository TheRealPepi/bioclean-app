import { useQuery } from "convex/react";
import { useNavigate } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import type { Role } from "../../../convex/lib/access";
import { CountChips } from "../../components/CountChips";
import { CenteredSpinner } from "../../components/Spinner";
import { formatShort, isoDate, shiftDays } from "../../lib/dates";
import { listLink } from "../../lib/listLink";
import { ROLE_LABELS } from "../../lib/me";
import { ROUTE_KIND_COPY } from "../../lib/routes";
import { useParamUpdater } from "../../lib/useParamUpdater";
import styles from "./ListPage.module.css";

type EmployeeType = Extract<Role, "driver" | "sales">;

/** What changes between a driver and a salesperson: the wording and where their row leads. */
const TYPES: Record<
  EmployeeType,
  {
    /** The value of `?tipo=`. */
    param: string;
    chip: string;
    person: string;
    count: string;
    last: string;
    units: (count: number) => string;
    /** Their work of the last 30 days, in the page that lists it. */
    link: (id: string, from: string, to: string) => string;
    linkTitle: string;
  }
> = {
  driver: {
    param: "chofer",
    chip: "Choferes",
    person: ROUTE_KIND_COPY.deliveries.role,
    count: ROUTE_KIND_COPY.deliveries.label,
    last: "Última entrega",
    units: (count) => (count === 1 ? "1 entrega" : `${count} entregas`),
    link: (id, from, to) => listLink("entregas", { chofer: id, desde: from, hasta: to }),
    linkTitle: "Ver sus entregas de los últimos 30 días",
  },
  sales: {
    param: "vendedor",
    chip: "Vendedores",
    person: ROUTE_KIND_COPY.visits.role,
    count: ROUTE_KIND_COPY.visits.label,
    last: "Última visita",
    units: (count) => (count === 1 ? "1 visita" : `${count} visitas`),
    link: (id, from, to) => listLink("visitas", { vendedor: id, desde: from, hasta: to }),
    linkTitle: "Ver sus visitas de los últimos 30 días",
  },
};
const TYPE_ORDER: EmployeeType[] = ["driver", "sales"];

export function EmployeesPage() {
  const navigate = useNavigate();
  const [params, update] = useParamUpdater();
  const data = useQuery(api.users.listEmployees);

  if (data === undefined) return <CenteredSpinner />;

  // One row for each type of work: who both delivers and visits has two.
  const counts = { driver: 0, sales: 0 };
  for (const employee of data.employees) counts[employee.type]++;
  const people = new Set(data.employees.map((e) => e._id)).size;
  const present = TYPE_ORDER.filter((type) => counts[type] > 0);

  // With only drivers or only salespeople there is nothing to choose between.
  const showChips = present.length === 2;
  const selected = showChips
    ? (TYPE_ORDER.find((type) => TYPES[type].param === params.get("tipo")) ?? null)
    : null;
  // The type the columns are worded for; null when the table mixes both.
  const view = selected ?? (present.length === 1 ? present[0] : null);

  const employees = selected ? data.employees.filter((e) => e.type === selected) : data.employees;
  const pending = selected
    ? data.pending.filter((p) => p.role === selected || p.role === "driverSales")
    : data.pending;

  const open = (employee: (typeof employees)[number]) => {
    const today = isoDate();
    navigate(TYPES[employee.type].link(employee._id, shiftDays(today, -30), today));
  };

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <div>
          <h1>Empleados</h1>
          <p>
            Choferes y vendedores de la empresa. Para dar acceso a alguien, agrega su correo de
            Google en Configuración › Usuarios.
          </p>
        </div>
      </div>

      {showChips && (
        <CountChips
          className={styles.typeChips}
          label="Filtrar por tipo de empleado"
          allLabel="Todos"
          total={people}
          options={TYPE_ORDER.map((type) => ({
            key: type,
            label: TYPES[type].chip,
            count: counts[type],
          }))}
          selected={selected}
          onSelect={(type) => update("tipo", type && TYPES[type].param)}
        />
      )}

      <section className={`card ${styles.tableCard}`}>
        {employees.length === 0 ? (
          <div className={styles.empty}>Ningún chofer ni vendedor ha entrado todavía.</div>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{view ? TYPES[view].person : "Empleado"}</th>
                <th className={styles.hideMobile}>Correo</th>
                <th className={styles.num}>{view ? TYPES[view].count : "Actividad"}</th>
                <th>{view ? TYPES[view].last : "Última actividad"}</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((e) => (
                <tr
                  key={`${e._id}:${e.type}`}
                  className={styles.clickable}
                  tabIndex={0}
                  title={TYPES[e.type].linkTitle}
                  onClick={() => open(e)}
                  onKeyDown={(event) => event.key === "Enter" && open(e)}
                >
                  <td>
                    <div className={styles.person}>
                      {e.image ? (
                        <img src={e.image} alt="" referrerPolicy="no-referrer" />
                      ) : (
                        <span className={styles.avatar}>{e.name.charAt(0).toUpperCase()}</span>
                      )}
                      <div>
                        <strong>{e.name}</strong>
                        {/* In a list of one type, only for someone of another role (the office covering a delivery, or who does both). */}
                        {e.role !== view && <span className={styles.sub}>{ROLE_LABELS[e.role]}</span>}
                      </div>
                    </div>
                  </td>
                  <td className={`${styles.muted} ${styles.hideMobile}`}>{e.email}</td>
                  <td className={styles.num}>
                    {view ? e.activityCount : TYPES[e.type].units(e.activityCount)}
                  </td>
                  <td className={styles.muted}>
                    {e.lastActivityAt ? formatShort(e.lastActivityAt) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {pending.length > 0 && (
        <section className={styles.pending}>
          <h2>Autorizados que aún no han entrado</h2>
          <ul>
            {pending.map((p) => (
              <li key={p.email}>
                {p.email} · {ROLE_LABELS[p.role]}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
