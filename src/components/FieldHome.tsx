import type { ReactNode } from "react";
import { formatShort, formatTime, isoDate } from "../lib/dates";
import styles from "./FieldHome.module.css";
import { UploadIcon } from "./Icons";
import { Spinner } from "./Spinner";

// What the deliveries and the visits share in the phone app's home screen:
// what is on the phone for when there is no signal, and what is on it still
// waiting to upload.

/** Lets them check, before leaving the signal area, that the client list is on the phone. */
export function ClientListInfo({
  count,
  syncedAt,
  online,
  today,
  describe,
}: {
  /** How many are on the phone; undefined if the list was never downloaded. */
  count: number | undefined;
  /** When the list was last refreshed from the server. */
  syncedAt: number | undefined;
  online: boolean;
  /** "YYYY-MM-DD", in the company's time. */
  today: string;
  /** What is on the phone, e.g. "12 clientes disponibles sin señal". */
  describe: (count: number) => string;
}) {
  if (count === undefined) {
    return online ? null : (
      <p className={styles.clientsInfo}>
        Abre la app con señal para descargar la lista de clientes.
      </p>
    );
  }
  const updated =
    syncedAt === undefined
      ? ""
      : ` · actualizada ${isoDate(syncedAt) === today ? `hoy ${formatTime(syncedAt)}` : formatShort(syncedAt)}`;
  return (
    <p className={styles.clientsInfo}>
      {describe(count)}
      {updated}
    </p>
  );
}

/**
 * "Por subir": what is saved on the phone and hasn't reached the server, one
 * `WaitingItem` each. With another `title` for who has two of these lists.
 */
export function WaitingSection({
  title = "Por subir",
  count,
  online,
  uploading,
  hasFailed,
  onSync,
  children,
}: {
  title?: string;
  count: number;
  online: boolean;
  /** One of them is going up right now. */
  uploading: boolean;
  /** The server rejected one: it waits for them to retry. */
  hasFailed: boolean;
  onSync: () => void;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <>
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle}>
          {title} · {count}
        </h2>
        {online && (hasFailed || !uploading) && (
          <button type="button" className="btn btn-ghost" onClick={onSync}>
            <UploadIcon size={18} /> {hasFailed ? "Reintentar" : "Subir ahora"}
          </button>
        )}
      </div>
      <p className={styles.waitingHint}>
        {online
          ? "Guardadas en el teléfono. Se están subiendo; deja la app abierta."
          : "Guardadas en el teléfono. Se subirán solas cuando haya señal y abras la app."}
      </p>
      <ul className={styles.list}>{children}</ul>
    </>
  );
}

export function WaitingItem({
  title,
  detail,
  uploading,
  error,
}: {
  title: string;
  detail: ReactNode;
  uploading: boolean;
  /** Why the server rejected it, if it did. */
  error: string | undefined;
}) {
  return (
    <li className={`card ${styles.item} ${error ? styles.itemFailed : ""}`}>
      <strong>{title}</strong>
      <div className={styles.itemMeta}>
        <span>{detail}</span>
        {uploading ? (
          <span className={`${styles.syncBadge} ${styles.syncUploading}`}>
            <Spinner size={12} /> Subiendo…
          </span>
        ) : error ? (
          <span className={`${styles.syncBadge} ${styles.syncFailed}`}>No se pudo subir</span>
        ) : (
          <span className={styles.syncBadge}>Pendiente de subir</span>
        )}
      </div>
      {error && <p className={styles.itemError}>{error}</p>}
    </li>
  );
}
