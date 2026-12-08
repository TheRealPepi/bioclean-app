import {
  VISIT_RESULT_META,
  VISIT_STATUS_META,
  visitResultStyle,
  visitStatusStyle,
  type VisitResult,
  type VisitStatus,
} from "../lib/visit";
import styles from "./StatusBadge.module.css";

/** How a visit ended, in its color. Looks like the status badge of a delivery. */
export function VisitResultBadge({ result, large }: { result: VisitResult; large?: boolean }) {
  return (
    <span
      className={`${styles.badge} ${large ? styles.large : ""}`}
      style={visitResultStyle(result)}
    >
      <i className={styles.dot} />
      {VISIT_RESULT_META[result].label}
    </span>
  );
}

/** How far along a visit is, for one that has no result to show yet (or was discarded). */
export function VisitStatusBadge({ status, large }: { status: VisitStatus; large?: boolean }) {
  return (
    <span
      className={`${styles.badge} ${large ? styles.large : ""}`}
      style={visitStatusStyle(status)}
    >
      <i className={styles.dot} />
      {VISIT_STATUS_META[status].label}
    </span>
  );
}
