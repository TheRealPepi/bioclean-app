import type { CSSProperties } from "react";
import { CheckIcon } from "./Icons";
import styles from "./ColorChoices.module.css";

export type ColorChoice<T extends string> = {
  value: T;
  label: string;
  /** Sets `--status-fg` and `--status-bg`: the option's color once chosen. */
  style: CSSProperties;
};

/**
 * One answer out of a few, each with its own color. Every answer is on screen
 * at once, all looking the same until one is chosen. Only taps.
 */
export function ColorChoices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** What is being asked, for screen readers. */
  label: string;
  options: readonly ColorChoice<T>[];
  value: T | undefined;
  onChange: (value: T) => void;
}) {
  return (
    <div className={styles.choices} role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            className={styles.option}
            style={option.style}
            onClick={() => onChange(option.value)}
          >
            <i className={styles.dot} />
            <span className={styles.text}>{option.label}</span>
            {/* Always there, so the text never moves when the answer changes. */}
            <span className={styles.mark}>{selected && <CheckIcon size={16} />}</span>
          </button>
        );
      })}
    </div>
  );
}
