import {
  VISIT_RESULT_META,
  VISIT_STATUS_META,
  visitOutcome,
  visitResultStyle,
  visitStatus,
  visitStatusStyle,
  type VisitProgress,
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

/** How a visit ended, once they said; until then, or if it was discarded, how far along it is. */
export function VisitOutcomeBadge({
  visit,
  now,
  large,
}: {
  visit: VisitProgress & { result?: VisitResult | null };
  now: number;
  large?: boolean;
}) {
  const outcome = visitOutcome(visit);
  return outcome ? (
    <VisitResultBadge result={outcome} large={large} />
  ) : (
    <VisitStatusBadge status={visitStatus(visit, now)} large={large} />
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
