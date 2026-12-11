import { useQuery } from "convex/react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { distanceMeters, isFarApart } from "../../convex/lib/geo";
import { ChevronLeftIcon, ExternalIcon } from "../components/Icons";
import { LocationMap, PhotoGrid } from "../components/Proof";
import { CenteredSpinner } from "../components/Spinner";
import { VisitOutcomeBadge } from "../components/VisitResultBadge";
import { formatIsoLong, formatLongDate, formatTime } from "../lib/dates";
import { googleMapsUrl } from "../lib/maps";
import { useNow } from "../lib/useNow";
import {
  formatAmount,
  formatDuration,
  VISIT_REJECTION_LABEL,
  VISIT_TYPE_LABEL,
  visitDurationLabel,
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
  // Of one they haven't left, as far as anyone knows: "en visita", "salida sin registrar".
  const stillOpen = visit.leftAt === null ? visitDurationLabel(visit, now).toLowerCase() : "";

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
              {visit.leftAt !== null ? ` a ${formatTime(visit.leftAt)}` : stillOpen && ` · ${stillOpen}`}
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
          <VisitOutcomeBadge visit={visit} now={now} large />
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

        {/*
          Where the phone was after "Terminar visita", which the report starts
          with and brings. A visit from before the check-in took the storefront
          photo has where it arrived instead, and the other one next to it: far
          from the arrival, they tapped "Terminar visita" late.
        */}
        <section className={`card ${base.section}`}>
          <h2 className={base.sectionTitle}>{arrival ? "Ubicación al llegar" : "Ubicación al salir"}</h2>
          {arrival ? (
            <LocationMap point={arrival} title="Mapa de la ubicación de la visita" />
          ) : leftLocation ? (
            <LocationMap point={leftLocation} title="Mapa de la ubicación al salir de la visita" />
          ) : (
            <p className={base.empty}>
              {reported || discarded
                ? "Sin ubicación registrada."
                : "Llega con el reporte, al terminar la visita."}
            </p>
          )}
          {arrival && leftLocation && (
            <p className={base.driverPosition}>
              Ubicación al salir:{" "}
              <span className={isFarApart(arrival, leftLocation) ? styles.far : undefined}>
                a {Math.round(distanceMeters(arrival, leftLocation))} m de la llegada
              </span>
              {leftLocation.accuracy !== undefined && ` (±${Math.round(leftLocation.accuracy)} m)`} ·{" "}
              <a href={googleMapsUrl(leftLocation)} target="_blank" rel="noreferrer">
                Ver <ExternalIcon size={12} />
              </a>
            </p>
          )}
          {arrival && visit.leftAt !== null && !leftLocation && (
            <p className={base.driverPosition}>Ubicación al salir: el teléfono no la obtuvo.</p>
          )}
        </section>
      </div>

      <section className={`card ${base.section}`}>
        <h2 className={base.sectionTitle}>Fotos</h2>
        {reported ? <PhotoGrid photos={photos} /> : <p className={base.empty}>{noReport}</p>}
      </section>
    </div>
  );
}
