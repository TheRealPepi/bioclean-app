import { useEffect, useRef, useState } from "react";
import { MAX_CONTACT_NAME, MAX_CONTACT_ROLE, MAX_NEXT_STEP, needsFollowUp } from "../../../convex/lib/visits";
import { ColorChoices } from "../../components/ColorChoices";
import { PinIcon } from "../../components/Icons";
import { PhotoCapture } from "../../components/PhotoCapture";
import { Spinner } from "../../components/Spinner";
import { VisitResultBadge } from "../../components/VisitResultBadge";
import { MapPreview, ReviewRow, Thumb } from "../../components/WizardSteps";
import shared from "../../components/WizardSteps.module.css";
import { formatIsoLong, formatTime, isoDate, shiftDays } from "../../lib/dates";
import type { LatLng } from "../../lib/draft";
import { getPosition } from "../../lib/geolocation";
import type { LocalVisit, ReportDraft } from "../../lib/localVisit";
import {
  CONTACT_ROLES,
  FOLLOW_UP_IN,
  formatAmount,
  formatDuration,
  NEXT_STEPS,
  parseAmount,
  VISIT_REJECTION_LABEL,
  VISIT_REJECTIONS,
  VISIT_RESULT_META,
  VISIT_RESULTS,
  VISIT_TYPE_LABEL,
  visitResultStyle,
  type VisitResult,
} from "../../lib/visit";
import type { CheckInDraft, CheckInStepKey, VisitStepKey } from "../../lib/visitSteps";
import styles from "./steps.module.css";

type Option<T extends string> = { value: T; label: string };

/** One answer out of a few short ones, all on screen. */
function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** What is being asked, for screen readers. */
  label: string;
  options: readonly Option<T>[];
  value: T | undefined;
  onChange: (value: T) => void;
}) {
  return (
    <div className={styles.chips} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className={styles.chip}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Llegada

/** The check-in, to look over before "Empezar visita" starts it. */
export function ConfirmArrivalStep({
  draft,
  onEdit,
}: {
  draft: CheckInDraft;
  onEdit: (key: CheckInStepKey) => void;
}) {
  return (
    <div className={shared.stack}>
      <div className={`card ${shared.review}`}>
        <ReviewRow label="Cliente" onEdit={() => onEdit("client")}>
          <strong>{draft.clientName}</strong>
          {!draft.clientId && <span className={shared.newTag}>Nuevo</span>}
          {draft.type && <span className={shared.muted}>{VISIT_TYPE_LABEL[draft.type]}</span>}
        </ReviewRow>
        <ReviewRow label="Foto" onEdit={() => onEdit("storefront")}>
          <div className={shared.thumbs}>
            <Thumb blob={draft.storefront} label="Fachada" />
          </div>
        </ReviewRow>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Salida

/**
 * Where the phone says they are once they tapped "Terminar visita", as proof
 * of the visit. Asked on reaching the step, and again whenever they want a
 * better one.
 */
export function LocationStep({
  value,
  onChange,
}: {
  value: LatLng | undefined;
  onChange: (location: LatLng) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function capture() {
    setBusy(true);
    setError(null);
    try {
      // Not one from before: it's the proof of where they are now.
      onChange(await getPosition(0));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const asked = useRef(false);
  useEffect(() => {
    if (value || asked.current) return;
    asked.current = true;
    void capture();
    // Once per visit to this step.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={shared.stack}>
      {value ? (
        <>
          <MapPreview point={value} title="Tu ubicación" />
          <button type="button" className="btn btn-ghost btn-lg" onClick={capture} disabled={busy}>
            {busy ? <Spinner size={20} /> : <PinIcon size={20} />}
            Actualizar ubicación
          </button>
        </>
      ) : (
        <button type="button" className={shared.bigAction} onClick={capture} disabled={busy}>
          {busy ? <Spinner size={40} /> : <PinIcon size={44} />}
          <span>{busy ? "Obteniendo ubicación…" : "Obtener ubicación"}</span>
        </button>
      )}
      {error && <p className="error-text">{error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Contacto

const OTHER_ROLE = "Otro";
const ROLE_OPTIONS = [...CONTACT_ROLES, OTHER_ROLE].map((value) => ({ value, label: value }));

export function ContactStep({
  value,
  card,
  onChange,
  onCard,
}: {
  value: ReportDraft["contact"];
  card: Blob | undefined;
  onChange: (contact: ReportDraft["contact"]) => void;
  onCard: (photo: Blob | undefined) => void;
}) {
  // A job that isn't one of the buttons is typed.
  const [typing, setTyping] = useState(
    () => value.role !== "" && !CONTACT_ROLES.includes(value.role),
  );
  return (
    <div className={styles.fields}>
      <label className={styles.field}>
        <span className="label">Nombre</span>
        <input
          className="input"
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
          maxLength={MAX_CONTACT_NAME}
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="done"
        />
      </label>

      <div className={styles.field}>
        <span className="label">Puesto</span>
        <Chips
          label="Puesto"
          options={ROLE_OPTIONS}
          value={typing ? OTHER_ROLE : value.role || undefined}
          onChange={(role) => {
            setTyping(role === OTHER_ROLE);
            onChange({ ...value, role: role === OTHER_ROLE ? "" : role });
          }}
        />
        {typing && (
          <input
            className="input"
            placeholder="Escribe el puesto"
            aria-label="Puesto"
            value={value.role}
            onChange={(e) => onChange({ ...value, role: e.target.value })}
            maxLength={MAX_CONTACT_ROLE}
            autoComplete="off"
            enterKeyHint="done"
            autoFocus
          />
        )}
      </div>

      <label className={styles.field}>
        <span className="label">WhatsApp</span>
        <input
          className="input"
          type="tel"
          inputMode="tel"
          placeholder="987 123 4567"
          value={value.whatsapp}
          onChange={(e) => onChange({ ...value, whatsapp: e.target.value })}
          autoComplete="off"
          enterKeyHint="done"
        />
      </label>

      <div className={styles.field}>
        <span className="label">Tarjeta de presentación (opcional)</span>
        <PhotoCapture
          compact
          kind="document"
          alt="Tarjeta de presentación"
          label="Tomar foto de la tarjeta"
          value={card}
          onChange={onCard}
        />
        {card && (
          <button type="button" className={styles.remove} onClick={() => onCard(undefined)}>
            Quitar la foto
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Resultado

const RESULT_OPTIONS = VISIT_RESULTS.map((value) => ({
  value,
  label: VISIT_RESULT_META[value].label,
  style: visitResultStyle(value),
}));

const REJECTION_OPTIONS = VISIT_REJECTIONS.map((value) => ({
  value,
  label: VISIT_REJECTION_LABEL[value],
}));

type ResultValue = Pick<ReportDraft, "result" | "orderAmount" | "rejectionReason">;

export function ResultStep({
  value,
  onChange,
}: {
  value: ResultValue;
  onChange: (changes: Partial<ResultValue>) => void;
}) {
  return (
    <div className={styles.fields}>
      <ColorChoices
        label="Resultado de la visita"
        options={RESULT_OPTIONS}
        value={value.result}
        onChange={(result) => onChange({ result })}
      />

      {value.result === "pedido" && (
        <label className={styles.field}>
          <span className="label">Monto del pedido</span>
          <input
            className={`input ${shared.bigInput}`}
            inputMode="decimal"
            placeholder="$ 0.00"
            value={value.orderAmount}
            onChange={(e) => onChange({ orderAmount: e.target.value })}
            autoComplete="off"
            enterKeyHint="done"
            autoFocus
          />
        </label>
      )}

      {value.result === "no_interesado" && (
        <div className={styles.field}>
          <span className="label">¿Por qué no le interesó?</span>
          <Chips
            label="Motivo"
            options={REJECTION_OPTIONS}
            value={value.rejectionReason}
            onChange={(rejectionReason) => onChange({ rejectionReason })}
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Próximo paso

type NextValue = Pick<ReportDraft, "nextStep" | "followUpOn">;

export function NextStep({
  result,
  visitDay,
  value,
  onChange,
}: {
  result: Exclude<VisitResult, "no_interesado">;
  /** The follow-up can't be before the day of the visit. */
  visitDay: string;
  value: NextValue;
  onChange: (changes: Partial<NextValue>) => void;
}) {
  const today = isoDate();
  const days = FOLLOW_UP_IN.map((o) => ({ value: shiftDays(today, o.days), label: o.label }));
  return (
    <div className={styles.fields}>
      <div className={styles.field}>
        <span className="label">¿Qué sigue?</span>
        <Chips
          label="Próximo paso"
          options={NEXT_STEPS[result].map((step) => ({ value: step, label: step }))}
          value={value.nextStep}
          onChange={(nextStep) => onChange({ nextStep })}
        />
        <input
          className="input"
          placeholder="O escríbelo"
          aria-label="Próximo paso"
          value={value.nextStep}
          onChange={(e) => onChange({ nextStep: e.target.value })}
          maxLength={MAX_NEXT_STEP}
          autoComplete="off"
          enterKeyHint="done"
        />
      </div>

      <div className={styles.field}>
        <span className="label">¿Cuándo?</span>
        <Chips
          label="Fecha de seguimiento"
          options={days}
          value={value.followUpOn}
          onChange={(followUpOn) => onChange({ followUpOn })}
        />
        <input
          className="input"
          type="date"
          aria-label="Fecha de seguimiento"
          min={visitDay}
          value={value.followUpOn}
          onChange={(e) => onChange({ followUpOn: e.target.value })}
        />
        {value.followUpOn && <p className={styles.day}>{formatIsoLong(value.followUpOn)}</p>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Revisión

export function FinishStep({
  draft,
  client,
  arrivedAt,
  leftAt,
  leftLocation,
  askStorefront,
  onEdit,
}: {
  draft: ReportDraft;
  /** Who the visit is with: said on arriving, not part of the report. */
  client: Pick<LocalVisit, "clientId" | "clientName" | "type">;
  /** The visit's own clock, shown but not part of the report: saving it changes neither. */
  arrivedAt: number;
  /** Missing when nobody recorded when they left. */
  leftAt: number | undefined;
  /** Where they were after leaving; not asked for without `leftAt`. */
  leftLocation: LatLng | undefined;
  /** The storefront photo is this report's to take (see `visitSteps`), not the check-in's. */
  askStorefront: boolean;
  onEdit: (key: VisitStepKey) => void;
}) {
  const amount = parseAmount(draft.orderAmount);
  return (
    <div className={`card ${shared.review}`}>
      <ReviewRow label="Llegada">{formatTime(arrivedAt)}</ReviewRow>
      <ReviewRow label="Salida">
        {leftAt !== undefined ? (
          <>
            {formatTime(leftAt)}
            <span className={shared.muted}>duró {formatDuration(leftAt - arrivedAt)}</span>
          </>
        ) : (
          "Sin registrar"
        )}
      </ReviewRow>
      <ReviewRow label="Cliente">
        <strong>{client.clientName}</strong>
        {!client.clientId && <span className={shared.newTag}>Nuevo</span>}
        {client.type && <span className={shared.muted}>{VISIT_TYPE_LABEL[client.type]}</span>}
      </ReviewRow>
      {leftAt !== undefined && (
        <ReviewRow label="Ubicación" onEdit={() => onEdit("location")}>
          {leftLocation ? (
            <>
              {leftLocation.lat.toFixed(5)}, {leftLocation.lng.toFixed(5)}
              {leftLocation.accuracy !== undefined && (
                <span className={shared.muted}>±{Math.round(leftLocation.accuracy)} m</span>
              )}
            </>
          ) : (
            "—"
          )}
        </ReviewRow>
      )}
      <ReviewRow label="Con quién hablaste" onEdit={() => onEdit("contact")}>
        <div className={shared.reviewStacked}>
          <span>
            {draft.contact.name.trim()} · {draft.contact.role.trim()}
          </span>
          <span className={shared.muted}>{draft.contact.whatsapp.trim()}</span>
        </div>
      </ReviewRow>
      <ReviewRow label="Resultado" onEdit={() => onEdit("result")}>
        {draft.result ? <VisitResultBadge result={draft.result} /> : "—"}
        {draft.result === "pedido" && amount !== undefined && <strong>{formatAmount(amount)}</strong>}
        {draft.result === "no_interesado" && draft.rejectionReason && (
          <span className={shared.muted}>{VISIT_REJECTION_LABEL[draft.rejectionReason]}</span>
        )}
      </ReviewRow>
      {draft.result && needsFollowUp(draft.result) && (
        <ReviewRow label="Próximo paso" onEdit={() => onEdit("next")}>
          <div className={shared.reviewStacked}>
            <span>{draft.nextStep.trim() || "—"}</span>
            {draft.followUpOn && (
              <span className={shared.muted}>{formatIsoLong(draft.followUpOn)}</span>
            )}
          </div>
        </ReviewRow>
      )}
      <ReviewRow label="Fotos" onEdit={askStorefront ? () => onEdit("storefront") : undefined}>
        <div className={shared.thumbs}>
          <Thumb blob={draft.photos.storefront} label="Fachada" />
          {draft.photos.card && <Thumb blob={draft.photos.card} label="Tarjeta" />}
        </div>
      </ReviewRow>
    </div>
  );
}
