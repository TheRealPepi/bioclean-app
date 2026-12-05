import { CheckIcon } from "../../components/Icons";
import type { Draft } from "../../lib/draft";
import { STATUS_META, STATUSES, statusStyle } from "../../lib/status";
import styles from "./OutcomeStep.module.css";

/**
 * The client says how the delivery went, right before signing: that all went
 * well, or which problem there was. Every answer is on screen at once, all
 * looking the same, and worded as the client would say it. Only taps: clients
 * don't have to type.
 * The signature covers this answer: changing it after signing asks for a new
 * signature (see SignatureStep).
 */
export function OutcomeStep({
  draft,
  onChange,
  onAnswered,
}: {
  draft: Draft;
  onChange: (changes: Partial<Draft>) => void;
  /** Called when a tap completes the answer (so the parent can move on to the signature). */
  onAnswered?: () => void;
}) {
  return (
    <div className={styles.choices} role="radiogroup" aria-label="¿Cómo llegó la entrega?">
      {STATUSES.map((status) => {
        const selected = draft.status === status;
        return (
          <button
            key={status}
            type="button"
            role="radio"
            aria-checked={selected}
            className={styles.option}
            style={statusStyle(status)}
            onClick={() => {
              // Also drops any explanation left from an older version of the app.
              onChange({ status, clientNotes: "" });
              onAnswered?.();
            }}
          >
            <i className={styles.dot} />
            <span className={styles.text}>{STATUS_META[status].clientLabel}</span>
            {/* Always there, so the text never moves when the answer changes. */}
            <span className={styles.mark}>{selected && <CheckIcon size={16} />}</span>
          </button>
        );
      })}
    </div>
  );
}
