import { useQuery } from "convex/react";
import { useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { distanceMeters, isFarApart } from "../../convex/lib/geo";
import { ChevronLeftIcon, ExternalIcon } from "../components/Icons";
import { Lightbox } from "../components/Lightbox";
import { CenteredSpinner } from "../components/Spinner";
import { VisitResultBadge, VisitStatusBadge } from "../components/VisitResultBadge";
import { formatIsoLong, formatLongDate, formatTime } from "../lib/dates";
import { googleMapsUrl, osmEmbedUrl } from "../lib/maps";
import { useNow } from "../lib/useNow";
import {
  departureUnrecorded,
  formatAmount,
  formatDuration,
  VISIT_REJECTION_LABEL,
  VISIT_TYPE_LABEL,
  visitStatus,
} from "../lib/visit";
import base from "./DeliveryPage.module.css";
import styles from "./VisitPage.module.css";

/**
 * One visit with its proof: when and where it started and ended, and its
 * report with the photos. Any of it may still be missing: the visit is here
 * from the moment the salesperson arrives. For the office, and for the
 * salesperson who made it.
 */
export function VisitPage({ home }: { home: string }) {
  const { id = "" } = useParams();
  const location = useLocation();
  const backTo = (location.state as { from?: string } | null)?.from ?? home;
  const visit = useQuery(api.visits.get, { id });
  const now = useNow();
  const [lightbox, setLightbox] = useState<{ url: string; caption: string } | null>(null);

  const back = (
    <Link to={backTo} className={base.back}>
      <ChevronLeftIcon size={18} /> Volver
    </Link>
  );

  if (visit === undefined) return <CenteredSpinner />;
  if (visit === null) {
    return (
      <div className={base.page}>
        {back}
        <div className={`card ${base.missing}`}>No se encontró esta visita.</div>
      </div>
    );
  }

  const discarded = visit.discardedAt !== null;
  const reported = visit.reportedAt !== null;
  const { location: arrival, leftLocation } = visit;
  const photos = [
    { caption: "Fachada", url: visit.storefrontPhotoUrl },
    // Only when one was taken: the card is optional.
    ...(visit.cardPhotoUrl ? [{ caption: "Tarjeta de presentación", url: visit.cardPhotoUrl }] : []),
  ];
  const noReport = discarded ? "La visita se canceló sin reporte." : "Sin reporte todavía.";

  return (
    <div className={base.page}>
      <div className={base.topbar}>{back}</div>

      <section className={`card ${base.hero}`}>
        <div>
          <div className={base.eyebrow}>
            Visita{visit.type && ` · ${VISIT_TYPE_LABEL[visit.type]}`}
          </div>
          <h1 className={base.client}>
            {/* Only the office gets the client's id: its page is theirs. */}
            {visit.clientId ? (
              <Link
                to={`/clientes/${visit.clientId}`}
                state={{ from: location.pathname }}
                className={base.clientLink}
                title="Abrir el cliente"
              >
                {visit.clientName}
              </Link>
            ) : (
              (visit.clientName ?? "Visita sin cliente")
            )}
          </h1>
          <div className={base.meta}>
            <span>{formatLongDate(visit.arrivedAt)}</span>
            <span>
              {formatTime(visit.arrivedAt)}
              {visit.leftAt !== null
                ? ` a ${formatTime(visit.leftAt)}`
                : discarded
                  ? ""
                  : departureUnrecorded(visit, now)
                    ? " · salida sin registrar"
                    : " · en visita"}
            </span>
            {visit.leftAt !== null && (
              <span>Duración: {formatDuration(visit.leftAt - visit.arrivedAt)}</span>
            )}
            {visit.discardedAt !== null && (
              <span>Cancelada a las {formatTime(visit.discardedAt)}</span>
            )}
            <span>Vendedor: {visit.salespersonName}</span>
          </div>
        </div>
        <div className={base.heroSide}>
          {/* How it ended, once they said; until then, how far along it is. */}
          {visit.result && !discarded ? (
            <VisitResultBadge result={visit.result} large />
          ) : (
            <VisitStatusBadge status={visitStatus(visit, now)} large />
          )}
          {visit.orderAmount !== null && (
            <span className={styles.amount}>{formatAmount(visit.orderAmount)}</span>
          )}
          {visit.rejectionReason && (
            <span className={styles.reason}>
              Motivo: {VISIT_REJECTION_LABEL[visit.rejectionReason]}
            </span>
          )}
        </div>
      </section>

      <div className={base.grid}>
        <section className={`card ${base.section}`}>
          <h2 className={base.sectionTitle}>Con quién habló</h2>
          {visit.contact ? (
            <p className={styles.facts}>
              <strong>{visit.contact.name}</strong>
              <span>{visit.contact.role}</span>
              {visit.contact.whatsapp && (
                <a href={`https://wa.me/${visit.contact.whatsapp}`} target="_blank" rel="noreferrer">
                  WhatsApp +{visit.contact.whatsapp} <ExternalIcon size={14} />
                </a>
              )}
            </p>
          ) : (
            <p className={`${base.empty} ${styles.facts}`}>{noReport}</p>
          )}

          {reported && (
            <>
              <h2 className={`${base.sectionTitle} ${styles.title}`}>Próximo paso</h2>
              {visit.nextStep ? (
                <p className={styles.facts}>
                  <strong>{visit.nextStep}</strong>
                  {visit.followUpOn && <span>Seguimiento: {formatIsoLong(visit.followUpOn)}</span>}
                </p>
              ) : (
                <p className={base.empty}>Sin seguimiento.</p>
              )}
            </>
          )}
        </section>

        <section className={`card ${base.section}`}>
          <h2 className={base.sectionTitle}>Ubicación al llegar</h2>
          {arrival ? (
            <>
              <iframe
                className={base.map}
                title="Mapa de la ubicación de la visita"
                src={osmEmbedUrl(arrival)}
                loading="lazy"
              />
              <div className={base.mapFooter}>
                <a href={googleMapsUrl(arrival)} target="_blank" rel="noreferrer">
                  Abrir en Google Maps <ExternalIcon size={14} />
                </a>
                {arrival.accuracy !== undefined && (
                  <span className={base.accuracy}>Precisión ±{Math.round(arrival.accuracy)} m</span>
                )}
              </div>
            </>
          ) : (
            <p className={base.empty}>El teléfono no obtuvo la ubicación al llegar.</p>
          )}
          {/* Where the phone was at "Terminar visita": far from the arrival, they tapped it late. */}
          {leftLocation && (
            <p className={base.driverPosition}>
              Ubicación al salir:{" "}
              {arrival ? (
                <span className={isFarApart(arrival, leftLocation) ? styles.far : undefined}>
                  a {Math.round(distanceMeters(arrival, leftLocation))} m de la llegada
                </span>
              ) : (
                "registrada"
              )}
              {leftLocation.accuracy !== undefined && ` (±${Math.round(leftLocation.accuracy)} m)`} ·{" "}
              <a href={googleMapsUrl(leftLocation)} target="_blank" rel="noreferrer">
                Ver <ExternalIcon size={12} />
              </a>
            </p>
          )}
          {visit.leftAt !== null && !leftLocation && (
            <p className={base.driverPosition}>Ubicación al salir: el teléfono no la obtuvo.</p>
          )}
        </section>
      </div>

      <section className={`card ${base.section}`}>
        <h2 className={base.sectionTitle}>Fotos</h2>
        {reported ? (
          <div className={base.photos}>
            {photos.map(({ caption, url }) => (
              <figure key={caption} className={base.photo}>
                {url ? (
                  <button type="button" onClick={() => setLightbox({ url, caption })}>
                    <img src={url} alt={caption} loading="lazy" />
                  </button>
                ) : (
                  <div className={base.photoMissing}>No disponible</div>
                )}
                <figcaption>{caption}</figcaption>
              </figure>
            ))}
            </div>
        ) : (
          <p className={base.empty}>{noReport}</p>
        )}
      </section>

      {lightbox && <Lightbox {...lightbox} onClose={() => setLightbox(null)} />}
    </div>
  );
}
