import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { ClientStatusBadge } from "../../components/ClientStatusBadge";
import { ChevronLeftIcon, ExternalIcon } from "../../components/Icons";
import { PaymentBadge } from "../../components/PaymentBadge";
import { RepeatBadge } from "../../components/RepeatBadge";
import { CenteredSpinner } from "../../components/Spinner";
import { StatusBadge } from "../../components/StatusBadge";
import { VisitResultBadge, VisitStatusBadge } from "../../components/VisitResultBadge";
import { CLIENT_STATUS_META, clientStatus } from "../../lib/clientStatus";
import { formatDay, formatIsoLong, formatShort, isoDate } from "../../lib/dates";
import { errorMessage } from "../../lib/errors";
import { googleMapsKey } from "../../lib/googleMaps";
import { googleMapsUrl, osmEmbedUrl } from "../../lib/maps";
import { NOTIFY_LABEL } from "../../lib/payment";
import { useNow } from "../../lib/useNow";
import { formatAmount, VISIT_TYPE_LABEL, visitStatus } from "../../lib/visit";
import base from "../DeliveryPage.module.css";
import {
  BillingDialog,
  ClientDetailsDialog,
  MergeClientDialog,
  ReminderHistory,
  RenameClientForm,
  type ClientDetails,
} from "./ClientDialogs";
import styles from "./ClientPage.module.css";
import list from "./ListPage.module.css";

// Only loaded when the office sets a location: it brings Google Maps with it.
const ClientLocationEditor = lazy(() =>
  import("./ClientLocationEditor").then((m) => ({ default: m.ClientLocationEditor })),
);

type Profile = NonNullable<FunctionReturnType<typeof api.clients.get>>;

const plural = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count} ${many}`;

/**
 * One client: what the office knows about it and everything it does to it
 * (rename, merge, contact data, location, payment reminders), with its latest
 * deliveries and visits.
 */
export function ClientPage() {
  const { id = "" } = useParams();
  // Starts over for another client: after a merge the page goes on to the one that stays.
  return <ClientProfile key={id} id={id} />;
}

function ClientProfile({ id }: { id: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const backTo = (location.state as { from?: string } | null)?.from ?? "/clientes";
  const profile = useQuery(api.clients.get, { id });
  const merge = useMutation(api.clients.merge);
  // Set while this client is being merged into another: it stops existing a
  // moment before the page moves on, and that isn't "not found".
  const merging = useRef(false);

  const back = (
    <Link to={backTo} className={base.back}>
      <ChevronLeftIcon size={18} /> Volver
    </Link>
  );

  if (profile === undefined || (profile === null && merging.current)) return <CenteredSpinner />;
  if (profile === null) {
    return (
      <div className={base.page}>
        {back}
        <div className={`card ${base.missing}`}>No se encontró este cliente.</div>
      </div>
    );
  }

  async function mergeInto(intoId: Id<"clients">) {
    merging.current = true;
    try {
      await merge({ fromId: profile!.client._id, intoId });
    } catch (e) {
      merging.current = false;
      throw e;
    }
    // Volver still leads to where they came from, not to the client that is gone.
    navigate(`/clientes/${intoId}`, { replace: true, state: location.state });
  }

  return <Loaded profile={profile} back={back} onMerge={mergeInto} />;
}

type Dialog = "merge" | "billing" | "details" | null;

function Loaded({
  profile,
  back,
  onMerge,
}: {
  profile: Profile;
  back: ReactNode;
  onMerge: (intoId: Id<"clients">) => Promise<void>;
}) {
  const { client } = profile;
  const location = useLocation();
  const navigate = useNavigate();
  const now = useNow();
  const clearLocation = useMutation(api.clients.clearLocation);
  const setProspect = useMutation(api.clients.setProspect);
  const [dialog, setDialog] = useState<Dialog>(null);
  // A contact from a visit, offered to the form of the client's data.
  const [suggested, setSuggested] = useState<Partial<ClientDetails>>();
  const [renaming, setRenaming] = useState(false);
  const [locating, setLocating] = useState(false);

  const status = clientStatus(client, now);
  const today = isoDate();
  const here = { state: { from: location.pathname } };

  // From its first one: the lists open on everything the client has.
  const deliveriesLink =
    profile.firstDeliveryAt !== null
      ? `/entregas?cliente=${client._id}&desde=${isoDate(profile.firstDeliveryAt)}&hasta=${today}`
      : null;
  const visitsLink =
    profile.firstVisitAt !== null
      ? `/visitas?cliente=${client._id}&desde=${isoDate(profile.firstVisitAt)}&hasta=${today}`
      : null;

  const act = (action: Promise<unknown>) => void action.catch((e) => alert(errorMessage(e)));

  function closeDialog() {
    setDialog(null);
    setSuggested(undefined);
  }

  const followUp = profile.nextFollowUp;
  const overdue = followUp !== null && followUp.followUpOn < today;

  const deliveries = (
    <section className={`card ${list.tableCard}`} key="deliveries">
      <div className={styles.cardHeader}>
        <h2 className={base.sectionTitle}>Últimas entregas</h2>
        {deliveriesLink && (
          <Link to={deliveriesLink} className={styles.seeAll}>
            Ver todas ({client.deliveryCount})
          </Link>
        )}
      </div>
      {profile.deliveries.length === 0 ? (
        <p className={`${base.empty} ${styles.none}`}>Aún no tiene entregas.</p>
      ) : (
        <table className={list.table}>
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Factura</th>
              <th className={list.hideMobile}>Chofer</th>
              <th>Estatus</th>
              <th className={list.hideMobile}>Pago</th>
            </tr>
          </thead>
          <tbody>
            {profile.deliveries.map((d) => {
              const open = () => navigate(`/entregas/${d._id}`, here);
              return (
                <tr
                  key={d._id}
                  className={list.clickable}
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(e) => e.key === "Enter" && open()}
                >
                  <td className={styles.nowrap}>{formatShort(d.deliveredAt)}</td>
                  <td>
                    {d.invoiceNumber}
                    {d.repeat && (
                      <span className={styles.below}>
                        <RepeatBadge repeat={d.repeat} />
                      </span>
                    )}
                  </td>
                  <td className={list.hideMobile}>
                    {d.driverName}
                    {d.vehicleName && <span className={list.sub}>{d.vehicleName}</span>}
                  </td>
                  <td>
                    <StatusBadge status={d.status} />
                  </td>
                  <td className={list.hideMobile}>
                    {d.payment ? <PaymentBadge payment={d.payment} /> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );

  const visits = (
    <section className={`card ${list.tableCard}`} key="visits">
      <div className={styles.cardHeader}>
        <h2 className={base.sectionTitle}>Últimas visitas</h2>
        {visitsLink && (
          <Link to={visitsLink} className={styles.seeAll}>
            Ver todas ({profile.visitCount})
          </Link>
        )}
      </div>
      {followUp && (
        <p className={`${styles.followUp} ${overdue ? styles.overdue : ""}`}>
          <strong>{overdue ? "Seguimiento vencido" : "Próximo seguimiento"}:</strong>{" "}
          {formatIsoLong(followUp.followUpOn)}
          {followUp.nextStep && ` · ${followUp.nextStep}`} · {followUp.salespersonName}
        </p>
      )}
      {profile.visits.length === 0 ? (
        <p className={`${base.empty} ${styles.none}`}>Aún no tiene visitas.</p>
      ) : (
        <table className={list.table}>
          <thead>
            <tr>
              <th>Llegada</th>
              <th className={list.hideMobile}>Vendedor</th>
              <th className={list.hideMobile}>Tipo</th>
              <th>Resultado</th>
              <th className={list.hideMobile}>Próximo paso</th>
            </tr>
          </thead>
          <tbody>
            {profile.visits.map((v) => {
              const open = () => navigate(`/visitas/${v._id}`, here);
              return (
                <tr
                  key={v._id}
                  className={list.clickable}
                  tabIndex={0}
                  onClick={open}
                  onKeyDown={(e) => e.key === "Enter" && open()}
                >
                  <td className={styles.nowrap}>{formatShort(v.arrivedAt)}</td>
                  <td className={list.hideMobile}>
                    {v.salespersonName}
                    {v.contactName && <span className={list.sub}>Habló con {v.contactName}</span>}
                  </td>
                  <td className={`${list.muted} ${list.hideMobile}`}>
                    {v.type ? VISIT_TYPE_LABEL[v.type] : "—"}
                  </td>
                  <td>
                    {/* How it ended, once they said; until then, how far along it is. */}
                    {v.result ? (
                      <VisitResultBadge result={v.result} />
                    ) : (
                      <VisitStatusBadge status={visitStatus(v, now)} />
                    )}
                    {v.orderAmount !== null && (
                      <span className={styles.below}>
                        <strong>{formatAmount(v.orderAmount)}</strong>
                      </span>
                    )}
                  </td>
                  <td className={list.hideMobile}>
                    {v.nextStep ?? <span className={list.muted}>—</span>}
                    {v.followUpOn && <span className={list.sub}>{formatIsoLong(v.followUpOn)}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );

  return (
    <div className={base.page}>
      <div className={base.topbar}>
        {back}
        <div className={styles.actions}>
          <button type="button" className="btn btn-ghost" onClick={() => setRenaming(true)}>
            Renombrar
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setDialog("merge")}>
            Fusionar…
          </button>
        </div>
      </div>

      <section className={`card ${base.hero}`}>
        <div className={styles.heroMain}>
          <div className={base.eyebrow}>{client.prospect ? "Prospecto" : "Cliente"}</div>
          {renaming ? (
            <div className={styles.rename}>
              <RenameClientForm client={client} onDone={() => setRenaming(false)} />
            </div>
          ) : (
            <h1 className={base.client}>{client.name}</h1>
          )}
          <div className={base.meta}>
            <span>
              {plural(client.deliveryCount, "entrega", "entregas")}
              {client.lastDeliveryAt !== null && ` · última el ${formatDay(client.lastDeliveryAt)}`}
            </span>
            <span>
              {plural(profile.visitCount, "visita", "visitas")}
              {profile.lastVisitAt !== null && ` · última el ${formatDay(profile.lastVisitAt)}`}
            </span>
          </div>
          {(deliveriesLink || visitsLink) && (
            <div className={`${styles.actions} ${styles.heroActions}`}>
              {deliveriesLink && (
                <Link to={deliveriesLink} className="btn btn-soft">
                  Ver entregas
                </Link>
              )}
              {visitsLink && (
                <Link to={visitsLink} className="btn btn-soft">
                  Ver visitas
                </Link>
              )}
            </div>
          )}
        </div>
        <div className={base.heroSide}>
          <ClientStatusBadge status={status} size="large" />
          <span className={styles.statusHelp}>{CLIENT_STATUS_META[status].help}</span>
          <div className={styles.actions}>
            {client.prospect ? (
              <button
                type="button"
                className="btn btn-ghost"
                title="Los choferes lo verán en su lista para entregarle"
                onClick={() => act(setProspect({ clientId: client._id, prospect: false }))}
              >
                Marcar como cliente
              </button>
            ) : (
              // Once delivered to, it is a client for good.
              client.deliveryCount === 0 && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  title="Los choferes dejarán de verlo hasta su primer pedido o entrega"
                  onClick={() => act(setProspect({ clientId: client._id, prospect: true }))}
                >
                  Volver a prospecto
                </button>
              )
            )}
          </div>
        </div>
      </section>

      <div className={base.grid}>
        <section className={`card ${base.section}`}>
          <div className={styles.sectionHeader}>
            <h2 className={base.sectionTitle}>Datos</h2>
            <div className={styles.actions}>
              <button type="button" className="btn btn-ghost" onClick={() => setDialog("details")}>
                Editar
              </button>
            </div>
          </div>
          <dl className={styles.rows}>
            <dt>Contacto</dt>
            <dd>{client.contactName ?? <span className={list.muted}>—</span>}</dd>
            <dt>Teléfono</dt>
            <dd>
              {client.phone ? (
                <a href={`tel:+${client.phone}`}>+{client.phone}</a>
              ) : (
                <span className={list.muted}>—</span>
              )}
            </dd>
            <dt>Dirección</dt>
            <dd>{client.address ?? <span className={list.muted}>—</span>}</dd>
            <dt>Notas</dt>
            <dd className={styles.notes}>{client.notes ?? <span className={list.muted}>—</span>}</dd>
          </dl>
        </section>

        <section className={`card ${base.section}`}>
          <div className={styles.sectionHeader}>
            <h2 className={base.sectionTitle}>Ubicación</h2>
            {!locating && (
              <div className={styles.actions}>
                {googleMapsKey !== null && (
                  <button type="button" className="btn btn-ghost" onClick={() => setLocating(true)}>
                    {client.location ? "Cambiar" : "Fijar ubicación"}
                  </button>
                )}
                {client.location && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      if (
                        confirm(
                          `¿Quitar la ubicación guardada de ${client.name}? La próxima entrega guardará una nueva.`,
                        )
                      ) {
                        act(clearLocation({ clientId: client._id }));
                      }
                    }}
                  >
                    Quitar
                  </button>
                )}
              </div>
            )}
          </div>
          {locating ? (
            <Suspense fallback={<CenteredSpinner />}>
              <ClientLocationEditor client={client} onDone={() => setLocating(false)} />
            </Suspense>
          ) : client.location ? (
            <>
              <iframe
                className={base.map}
                title="Mapa de la ubicación del cliente"
                src={osmEmbedUrl(client.location)}
                loading="lazy"
              />
              <div className={base.mapFooter}>
                <a href={googleMapsUrl(client.location)} target="_blank" rel="noreferrer">
                  Abrir en Google Maps <ExternalIcon size={14} />
                </a>
                {client.location.accuracy !== undefined && (
                  <span className={base.accuracy}>
                    Precisión ±{Math.round(client.location.accuracy)} m
                  </span>
                )}
              </div>
            </>
          ) : (
            <p className={base.empty}>
              Sin ubicación guardada. Se guarda sola en su primera entrega.
            </p>
          )}
        </section>

        <section className={`card ${base.section}`}>
          <div className={styles.sectionHeader}>
            <h2 className={base.sectionTitle}>Recordatorios de pago</h2>
            <div className={styles.actions}>
              <button type="button" className="btn btn-ghost" onClick={() => setDialog("billing")}>
                Editar
              </button>
            </div>
          </div>
          <dl className={styles.rows}>
            <dt>Avisar por</dt>
            <dd>
              {client.notifyBy ? (
                NOTIFY_LABEL[client.notifyBy]
              ) : (
                <span className={list.muted}>No se le avisa</span>
              )}
            </dd>
            <dt>Días de crédito</dt>
            <dd>{client.creditDays ?? <span className={list.muted}>—</span>}</dd>
            <dt>Correo</dt>
            <dd>{client.email ?? <span className={list.muted}>—</span>}</dd>
            <dt>WhatsApp</dt>
            <dd>
              {client.whatsapp ? `+${client.whatsapp}` : <span className={list.muted}>—</span>}
            </dd>
          </dl>
          <ReminderHistory client={client} />
        </section>

        <section className={`card ${base.section}`}>
          <h2 className={base.sectionTitle}>Contactos de visitas</h2>
          {profile.contacts.length === 0 ? (
            <p className={base.empty}>
              Aún no hay contactos: salen de los reportes de visita de los vendedores.
            </p>
          ) : (
            <ul className={styles.contacts}>
              {profile.contacts.map((contact) => (
                <li key={contact.visitId}>
                  <div>
                    <strong>{contact.name}</strong>
                    <span className={list.sub}>
                      {contact.role} ·{" "}
                      <Link to={`/visitas/${contact.visitId}`} state={here.state}>
                        visita del {formatDay(contact.lastSeenAt)}
                      </Link>
                    </span>
                    {contact.whatsapp && (
                      <a
                        className={styles.whatsapp}
                        href={`https://wa.me/${contact.whatsapp}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        WhatsApp +{contact.whatsapp} <ExternalIcon size={14} />
                      </a>
                    )}
                  </div>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      title="Copia su nombre y su número a los datos del cliente, para revisarlos y guardarlos"
                      onClick={() => {
                        setSuggested({
                          contactName: contact.name,
                          ...(contact.whatsapp ? { phone: contact.whatsapp } : {}),
                        });
                        setDialog("details");
                      }}
                    >
                      Usar como contacto
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* What a prospect has is visits; a client, deliveries first. */}
      {client.prospect ? [visits, deliveries] : [deliveries, visits]}

      {dialog === "merge" && (
        <MergeClientDialog from={client} onClose={closeDialog} onConfirm={onMerge} />
      )}
      {dialog === "billing" && <BillingDialog client={client} onClose={closeDialog} />}
      {dialog === "details" && (
        <ClientDetailsDialog client={client} suggested={suggested} onClose={closeDialog} />
      )}
    </div>
  );
}
