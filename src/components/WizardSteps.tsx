import type { ReactNode } from "react";
import type { LatLng } from "../lib/draft";
import { osmEmbedUrl } from "../lib/maps";
import { useObjectUrl } from "../lib/useObjectUrl";
import { useOnline } from "../lib/useOnline";
import { AlertIcon, PinIcon } from "./Icons";
import styles from "./WizardSteps.module.css";

// What the steps of the phone's wizards share (a delivery, a visit's arrival
// and its report): the map of a position just taken, and the rows of the last
// step, where everything is looked over before saving.

/** Where the phone says it is, on a map, with how exact that is. */
export function MapPreview({ point, title }: { point: LatLng; title: string }) {
  const online = useOnline();
  return (
    <>
      {online ? (
        <iframe className={styles.map} title={title} src={osmEmbedUrl(point)} />
      ) : (
        <div className={`${styles.map} ${styles.mapOffline}`}>
          <PinIcon size={28} />
          <span>El mapa aparecerá cuando haya señal.</span>
        </div>
      )}
      <div className={styles.locationInfo}>
        <span>
          {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
        </span>
        {point.accuracy !== undefined && <span>Precisión ±{Math.round(point.accuracy)} m</span>}
      </div>
      {point.accuracy !== undefined && point.accuracy > 100 && (
        <p className={styles.warning}>
          <AlertIcon size={18} />
          <span>La precisión es baja. Si puedes, sal al aire libre y actualiza.</span>
        </p>
      )}
    </>
  );
}

/** A photo they took, small, in the review. */
export function Thumb({ blob, label }: { blob: Blob | undefined; label: string }) {
  const url = useObjectUrl(blob);
  return (
    <figure className={styles.thumb}>
      {url ? <img src={url} alt={label} /> : <div />}
      <figcaption>{label}</figcaption>
    </figure>
  );
}

/** One thing to look over, with the way back to the step that asked for it. */
export function ReviewRow({
  label,
  onEdit,
  children,
}: {
  label: string;
  /** Left out for what can no longer be changed. */
  onEdit?: () => void;
  children: ReactNode;
}) {
  return (
    <div className={styles.reviewRow}>
      <div className={styles.reviewLabel}>
        <span>{label}</span>
        {onEdit && (
          <button type="button" onClick={onEdit}>
            Editar
          </button>
        )}
      </div>
      <div className={styles.reviewValue}>{children}</div>
    </div>
  );
}
