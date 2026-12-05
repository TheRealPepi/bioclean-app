import { useRef, useState, type ChangeEvent } from "react";
import { compressImage, PHOTO_PRESETS, type PhotoKind } from "../lib/image";
import { useObjectUrl } from "../lib/useObjectUrl";
import { CameraIcon } from "./Icons";
import styles from "./PhotoCapture.module.css";
import { Spinner } from "./Spinner";

export function PhotoCapture({
  value,
  onChange,
  alt,
  compact,
  kind = "scene",
  label = "Tomar foto",
}: {
  value: Blob | undefined;
  onChange: (photo: Blob) => void;
  alt: string;
  /** Smaller, for several photos on the same screen. */
  compact?: boolean;
  /** "document" for facturas, which must stay readable; "scene" for everything else. */
  kind?: PhotoKind;
  /** On the button that opens the camera, while there's no photo yet. */
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previewUrl = useObjectUrl(value);

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { maxSide, quality } = PHOTO_PRESETS[kind];
      const { blob } = await compressImage(file, maxSide, quality);
      onChange(blob);
    } catch {
      setError("No se pudo leer la foto. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  const openCamera = () => inputRef.current?.click();

  return (
    <div className={compact ? styles.compact : undefined}>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => void handleFile(e)}
      />

      {previewUrl ? (
        <div className={styles.preview}>
          <img src={previewUrl} alt={alt} />
          <button type="button" className="btn btn-ghost" onClick={openCamera} disabled={busy}>
            {busy ? <Spinner size={18} /> : <CameraIcon size={18} />}
            Tomar de nuevo
          </button>
        </div>
      ) : (
        <button type="button" className={styles.capture} onClick={openCamera} disabled={busy}>
          {busy ? <Spinner size={40} /> : <CameraIcon size={44} />}
          <span className={styles.captureLabel}>{busy ? "Procesando…" : label}</span>
        </button>
      )}

      {error && <p className="error-text">{error}</p>}
    </div>
  );
}
