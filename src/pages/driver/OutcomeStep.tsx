import { ColorChoices } from "../../components/ColorChoices";
import type { Draft } from "../../lib/draft";
import { STATUS_META, STATUSES, statusStyle } from "../../lib/status";

const OPTIONS = STATUSES.map((status) => ({
  value: status,
  label: STATUS_META[status].clientLabel,
  style: statusStyle(status),
}));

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
    <ColorChoices
      label="¿Cómo llegó la entrega?"
      options={OPTIONS}
      value={draft.status}
      onChange={(status) => {
        // Also drops any explanation left from an older version of the app.
        onChange({ status, clientNotes: "" });
        onAnswered?.();
      }}
    />
  );
}
