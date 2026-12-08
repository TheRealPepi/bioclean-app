import { CLIENT_STATUS_META, clientStatusStyle, type ClientStatus } from "../lib/clientStatus";
import styles from "./StatusBadge.module.css";

/** Whether a client is active, inactive or still a prospect. Looks like the status badge of a delivery. */
export function ClientStatusBadge({
  status,
  size,
}: {
  status: ClientStatus;
  size?: "large" | "small";
}) {
  const meta = CLIENT_STATUS_META[status];
  return (
    <span
      className={`${styles.badge} ${size ? styles[size] : ""}`}
      style={clientStatusStyle(status)}
      title={meta.help}
    >
      <i className={styles.dot} />
      {meta.label}
    </span>
  );
}

/**
 * Only the colour of the status, where there is no room for the badge.
 * `decorative` when its name is written beside it.
 */
export function ClientStatusDot({
  status,
  decorative,
}: {
  status: ClientStatus;
  decorative?: boolean;
}) {
  const label = CLIENT_STATUS_META[status].label;
  return (
    <i
      className={styles.statusDot}
      style={clientStatusStyle(status)}
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": label, title: label })}
    />
  );
}
