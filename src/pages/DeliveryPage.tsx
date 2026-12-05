import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import {
  ChevronLeftIcon,
  CloseIcon,
  DownloadIcon,
  ExternalIcon,
} from "../components/Icons";
import { CenteredSpinner, Spinner } from "../components/Spinner";
import { PaymentBadge } from "../components/PaymentBadge";
import { StatusBadge } from "../components/StatusBadge";
import { formatDay, formatLongDate, formatTime, startOfDay } from "../lib/dates";
import { errorMessage } from "../lib/errors";
import { distanceMeters } from "../../convex/lib/geo";
import { googleMapsUrl, osmEmbedUrl } from "../lib/maps";
import {
  LOCATION_SOURCE_LABEL,
  REMINDER_CHANNEL_LABEL,
  REMINDER_KIND_LABEL,
  type ReminderChannel,
  type ReminderKind,
} from "../lib/payment";
import { downloadDeliveryPdf, type DeliveryDetails } from "../lib/pdf";
import { REPEAT_META } from "../lib/repeat";
import { STATUS_META, statusStyle } from "../lib/status";
import styles from "./DeliveryPage.module.css";

export function DeliveryPage() {
  const { id = "" } = useParams();
  const location = useLocation();
  const backTo = (location.state as { from?: string } | null)?.from ?? "/";
  const delivery = useQuery(api.deliveries.get, { id });
  const [lightbox, setLightbox] = useState<{ url: string; caption: string } | null>(null);

  const back = (
    <Link to={backTo} className={styles.back}>
      <ChevronLeftIcon size={18} /> Volver
    </Link>
  );

  if (delivery === undefined) return <CenteredSpinner />;
  if (delivery === null) {
    return (
      <div className={styles.page}>
        {back}
        <div className={`card ${styles.missing}`}>No se encontró esta entrega.</div>
      </div>
    );
  }

  const photos = [
    ...delivery.photos.goodsAll.map((url, i, all) => ({
      caption: all.length === 1 ? "Mercancía" : `Mercancía ${i + 1}`,
      url,
    })),
    { caption: "Quien recibe", url: delivery.photos.receiver },
    ...delivery.invoices.map((i) => ({ caption: `Factura ${i.number}`, url: i.url })),
  ];

  return (
    <div className={styles.page}>
      <div className={styles.topbar}>
        {back}
        <PdfButton delivery={delivery} />
      </div>

      <section className={`card ${styles.hero}`}>
        <div>
          <div className={styles.eyebrow}>
            {delivery.invoices.length > 1 ? "Facturas" : "Factura"} {delivery.invoiceNumber}
          </div>
          <h1 className={styles.client}>{delivery.clientName}</h1>
          <div className={styles.meta}>
            <span>{formatLongDate(delivery.deliveredAt)}</span>
            <span>{formatTime(delivery.deliveredAt)}</span>
            <span>Chofer: {delivery.driverName}</span>
            {delivery.vehicleName && <span>Vehículo: {delivery.vehicleName}</span>}
          </div>
          {delivery.invoices.map(
            (invoice) =>
              invoice.repeat && (
                <RepeatNote
                  key={invoice.number}
                  invoice={invoice}
                  from={location.pathname}
                />
              ),
          )}
        </div>
        <div className={styles.heroSide}>
          <div className={styles.badges}>
            <StatusBadge status={delivery.status} large />
            {delivery.payment && <PaymentBadge payment={delivery.payment} large />}
          </div>
          <PaymentControl delivery={delivery} />
        </div>
      </section>

      <div className={styles.grid}>
        <section className={`card ${styles.section}`}>
          {delivery.clientNotes && (
            <div className={styles.clientNotes} style={statusStyle(delivery.status)}>
              <h2 className={styles.sectionTitle}>Comentario del cliente</h2>
              <p className={styles.notes}>{delivery.clientNotes}</p>
            </div>
          )}
          <h2 className={styles.sectionTitle}>Anotaciones del chofer</h2>
          <p className={delivery.notes ? styles.notes : styles.empty}>
            {delivery.notes || "Sin anotaciones."}
          </p>
        </section>

        <section className={`card ${styles.section}`}>
          <h2 className={styles.sectionTitle}>Ubicación de entrega</h2>
          {delivery.locationSource && (
            <p
              className={`${styles.sourceTag} ${
                delivery.locationSource === "modificada" ? styles.sourceChanged : ""
              }`}
            >
              {LOCATION_SOURCE_LABEL[delivery.locationSource]}
            </p>
          )}
          <iframe
            className={styles.map}
            title="Mapa de la ubicación de entrega"
            src={osmEmbedUrl(delivery.location)}
            loading="lazy"
          />
          <div className={styles.mapFooter}>
            <a href={googleMapsUrl(delivery.location)} target="_blank" rel="noreferrer">
              Abrir en Google Maps <ExternalIcon size={14} />
            </a>
            {delivery.location.accuracy !== undefined && (
              <span className={styles.accuracy}>
                Precisión ±{Math.round(delivery.location.accuracy)} m
              </span>
            )}
          </div>
          {delivery.driverPosition && (
            <p className={styles.driverPosition}>
              Posición del chofer al registrar: a{" "}
              {Math.round(distanceMeters(delivery.location, delivery.driverPosition))} m de la
              ubicación
              {delivery.driverPosition.accuracy !== undefined &&
                ` (±${Math.round(delivery.driverPosition.accuracy)} m)`}{" "}
              ·{" "}
              <a href={googleMapsUrl(delivery.driverPosition)} target="_blank" rel="noreferrer">
                Ver <ExternalIcon size={12} />
              </a>
            </p>
          )}
        </section>
      </div>

      <section className={`card ${styles.section}`}>
        <h2 className={styles.sectionTitle}>Firma de conformidad del cliente</h2>
        {delivery.signature ? (
          <div className={styles.signature}>
            {delivery.signature.url ? (
              <img src={delivery.signature.url} alt="Firma del cliente" />
            ) : (
              <p className={styles.empty}>Imagen de la firma no disponible.</p>
            )}
            <p>
              Firmado el {formatLongDate(delivery.signature.signedAt)},{" "}
              {formatTime(delivery.signature.signedAt)}
            </p>
          </div>
        ) : (
          <p className={styles.empty}>Sin firma (entrega anterior a la firma digital).</p>
        )}
      </section>

      <section className={`card ${styles.section}`}>
        <h2 className={styles.sectionTitle}>Fotos</h2>
        <div className={styles.photos}>
          {photos.map(({ caption, url }) => (
            <figure key={caption} className={styles.photo}>
              {url ? (
                <button type="button" onClick={() => setLightbox({ url, caption })}>
                  <img src={url} alt={caption} loading="lazy" />
                </button>
              ) : (
                <div className={styles.photoMissing}>No disponible</div>
              )}
              <figcaption>{caption}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      {lightbox && <Lightbox {...lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}

/** A factura that was already in an earlier delivery: a confirmed follow-up or a possible duplicate. */
function RepeatNote({
  invoice,
  from,
}: {
  invoice: DeliveryDetails["invoices"][number];
  from: string;
}) {
  const { repeat, previous } = invoice;
  if (!repeat) return null;
  const when = previous && (
    <>
      {formatDay(previous.deliveredAt)}, {formatTime(previous.deliveredAt)}
    </>
  );
  const earlier =
    previous &&
    (previous.id ? (
      <Link to={`/entregas/${previous.id}`} state={{ from }}>
        entrega del {when}
      </Link>
    ) : (
      <>entrega del {when}</>
    ));
  const details =
    previous &&
    ` (${[
      previous.otherClientName && `otro cliente: ${previous.otherClientName}`,
      previous.driverName,
      STATUS_META[previous.status].label,
    ]
      .filter(Boolean)
      .join(" · ")})`;

  return (
    <p className={`${styles.repeatNote} ${repeat === "posible_duplicado" ? styles.repeatWarn : ""}`}>
      <strong>
        Factura {invoice.number} · {REPEAT_META[repeat].label}
      </strong>
      {repeat === "seguimiento" ? (
        earlier ? (
          <>
            : seguimiento de la {earlier}
            {details}.
          </>
        ) : (
          <>: el chofer indicó que es un seguimiento.</>
        )
      ) : (
        <>
          : ya estaba en {earlier ? <>la {earlier}</> : "otra entrega"}
          {details}
          {previous?.otherClientName
            ? ". Solo puede haber seguimiento con el mismo cliente."
            : " y no se confirmó como seguimiento."}
        </>
      )}
    </p>
  );
}

/** Admin only: payment deadline, reminders sent and "mark as paid". */
function PaymentControl({ delivery }: { delivery: DeliveryDetails }) {
  const setPayment = useMutation(api.deliveries.setPayment);
  const [saving, setSaving] = useState(false);

  if (!delivery.isAdmin || !delivery.payment) return null;
  const paid = delivery.payment === "pagado";

  async function change() {
    if (paid && !confirm("¿Volver a marcar esta entrega como crédito (pendiente de pago)?")) return;
    setSaving(true);
    try {
      await setPayment({ id: delivery._id, payment: paid ? "credito" : "pagado" });
    } catch (e) {
      alert(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  const reminders = delivery.reminded.map((marker) => {
    const [kind, channel] = marker.split(":") as [ReminderKind, ReminderChannel];
    return `${REMINDER_KIND_LABEL[kind].toLowerCase()} por ${REMINDER_CHANNEL_LABEL[channel]}`;
  });

  return (
    <div className={styles.paymentControl}>
      {paid ? (
        delivery.paidAt !== null && <span>Marcada como pagada el {formatDay(delivery.paidAt)}</span>
      ) : delivery.dueDate ? (
        <span>Vence el {formatDay(startOfDay(delivery.dueDate))}</span>
      ) : (
        <span>Sin fecha límite: el cliente no tiene días de crédito.</span>
      )}
      {reminders.length > 0 && <span>Avisos enviados: {reminders.join(", ")}</span>}
      <button type="button" className="btn btn-soft" disabled={saving} onClick={() => void change()}>
        {paid ? "Volver a crédito" : "Marcar como pagado"}
      </button>
    </div>
  );
}

function PdfButton({ delivery }: { delivery: DeliveryDetails }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  return (
    <div className={styles.pdf}>
      <button
        type="button"
        className="btn btn-primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(false);
          try {
            await downloadDeliveryPdf(delivery);
          } catch {
            setError(true);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Spinner size={18} light /> : <DownloadIcon size={18} />}
        {busy ? "Generando PDF…" : "Descargar PDF"}
      </button>
      {error && <span className="error-text">No se pudo generar el PDF.</span>}
    </div>
  );
}

function Lightbox({ url, caption, onClose }: { url: string; caption: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className={styles.lightbox} role="dialog" aria-label={caption} onClick={onClose}>
      <button type="button" className={styles.lightboxClose} aria-label="Cerrar" onClick={onClose}>
        <CloseIcon size={24} />
      </button>
      <img src={url} alt={caption} onClick={(e) => e.stopPropagation()} />
      <div className={styles.lightboxCaption}>
        {caption} ·{" "}
        <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
          Abrir original
        </a>
      </div>
    </div>
  );
}
