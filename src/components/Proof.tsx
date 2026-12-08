import { useState } from "react";
import { googleMapsUrl, osmEmbedUrl } from "../lib/maps";
import { ExternalIcon } from "./Icons";
import { Lightbox } from "./Lightbox";
import styles from "./Proof.module.css";

/** A saved position on a map, with the way out to Google Maps and how exact the phone said it was. */
export function LocationMap({
  point,
  title,
}: {
  point: { lat: number; lng: number; accuracy?: number };
  /** What the map shows, for screen readers. */
  title: string;
}) {
  return (
    <>
      <iframe className={styles.map} title={title} src={osmEmbedUrl(point)} loading="lazy" />
      <div className={styles.mapFooter}>
        <a href={googleMapsUrl(point)} target="_blank" rel="noreferrer">
          Abrir en Google Maps <ExternalIcon size={14} />
        </a>
        {point.accuracy !== undefined && (
          <span className={styles.accuracy}>Precisión ±{Math.round(point.accuracy)} m</span>
        )}
      </div>
    </>
  );
}

/**
 * Photos side by side, each under its caption; a tap opens it over the whole
 * screen. One whose file is gone still shows its place. Captions are the keys:
 * no two alike.
 */
export function PhotoGrid({ photos }: { photos: { caption: string; url: string | null }[] }) {
  const [open, setOpen] = useState<{ url: string; caption: string } | null>(null);
  return (
    <>
      <div className={styles.photos}>
        {photos.map(({ caption, url }) => (
          <figure key={caption} className={styles.photo}>
            {url ? (
              <button type="button" onClick={() => setOpen({ url, caption })}>
                <img src={url} alt={caption} loading="lazy" />
              </button>
            ) : (
              <div className={styles.photoMissing}>No disponible</div>
            )}
            <figcaption>{caption}</figcaption>
          </figure>
        ))}
      </div>
      {open && <Lightbox {...open} onClose={() => setOpen(null)} />}
    </>
  );
}
