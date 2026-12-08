import { useEffect } from "react";
import { CloseIcon } from "./Icons";
import styles from "./Lightbox.module.css";

/** A photo over the whole screen; closes with Escape or a tap outside it. */
export function Lightbox({ url, caption, onClose }: { url: string; caption: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className={styles.root} role="dialog" aria-label={caption} onClick={onClose}>
      <button type="button" className={styles.close} aria-label="Cerrar" onClick={onClose}>
        <CloseIcon size={24} />
      </button>
      <img src={url} alt={caption} onClick={(e) => e.stopPropagation()} />
      <div className={styles.caption}>
        {caption} ·{" "}
        <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
          Abrir original
        </a>
      </div>
    </div>
  );
}
