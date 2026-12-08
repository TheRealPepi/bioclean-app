import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CloseIcon } from "./Icons";
import { Spinner } from "./Spinner";
import frame from "./WizardFrame.module.css";

/**
 * A full-screen wizard on the phone: what it is and how far along on top, one
 * step in the middle, and "Atrás" / "Siguiente" at the bottom. The last step's
 * button is the one that saves (`saveLabel`). Never silently disabled: `onNext`
 * says what is missing through `error`.
 */
export function WizardFrame({
  title,
  detail,
  closeLabel,
  stepIndex,
  stepCount,
  heading,
  hint,
  error,
  busy,
  saveLabel,
  onBack,
  onNext,
  children,
}: {
  title: string;
  /** Shown before "Paso 1 de 3": what the wizard is about, e.g. the client. */
  detail?: string;
  /** What closing does, for screen readers: whether anything is kept. */
  closeLabel: string;
  stepIndex: number;
  stepCount: number;
  heading: string;
  hint?: string;
  error: string | null;
  /** Saving: nothing can be tapped meanwhile. */
  busy: boolean;
  saveLabel: string;
  /** Missing on the first step. */
  onBack?: () => void;
  onNext: () => void;
  children: ReactNode;
}) {
  const isLast = stepIndex === stepCount - 1;
  return (
    <div className={frame.wizard}>
      <header className={frame.header}>
        <div className={frame.headerRow}>
          <Link to="/" className={frame.close} aria-label={closeLabel}>
            <CloseIcon size={22} />
          </Link>
          <div className={frame.headerText}>
            <strong>{title}</strong>
            <span>
              {detail && `${detail} · `}Paso {stepIndex + 1} de {stepCount}
            </span>
          </div>
        </div>
        <div className={frame.progress}>
          <div style={{ width: `${((stepIndex + 1) / stepCount) * 100}%` }} />
        </div>
      </header>

      <main className={frame.body}>
        <h1 className={frame.title}>{heading}</h1>
        {hint && <p className={frame.hint}>{hint}</p>}

        {children}

        {error && (
          <p className={frame.error} role="alert">
            {error}
          </p>
        )}
      </main>

      <footer className={frame.footer}>
        {onBack && (
          <button type="button" className="btn btn-ghost btn-lg" onClick={onBack} disabled={busy}>
            Atrás
          </button>
        )}
        <button
          type="button"
          className={`btn btn-primary btn-lg ${frame.next}`}
          onClick={onNext}
          disabled={busy}
        >
          {!isLast ? (
            "Siguiente"
          ) : busy ? (
            <>
              <Spinner size={20} light /> Guardando…
            </>
          ) : (
            saveLabel
          )}
        </button>
      </footer>
    </div>
  );
}
