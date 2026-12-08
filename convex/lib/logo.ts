// The company's logo, shown in the app's header. The settings page checks the
// image someone picks against these rules and shrinks it before uploading; the
// server checks what it is given against the same ones.

export type LogoSize = { width: number; height: number };

/** Both sides, in pixels: enough for the header on a phone with a dense screen. */
export const LOGO_MIN_SIDE = 120;

/**
 * Width divided by height. From a little taller than a square up to a
 * horizontal logo four times as wide as it is tall: anything else ends up
 * tiny or squeezes the rest of the header.
 */
export const LOGO_MIN_RATIO = 3 / 4;
export const LOGO_MAX_RATIO = 4;

/** A bigger image is shrunk to this height before it is stored. */
export const LOGO_MAX_HEIGHT = 240;

/** What the browser stores: a JPEG stays a JPEG, anything else becomes a PNG. */
export const LOGO_TYPES: readonly string[] = ["image/png", "image/jpeg"];

/** Of the stored file, which every phone downloads to draw the header. */
export const LOGO_MAX_BYTES = 1024 * 1024;

/** Why an image of this size can't be the logo, as told to who chose it; null if it can. */
export function logoProblem({ width, height }: LogoSize): string | null {
  if (!(width > 0) || !(height > 0)) return "No se pudo leer el tamaño de la imagen.";
  const ratio = width / height;
  if (ratio < LOGO_MIN_RATIO) {
    return "El logo es demasiado alto y angosto. Usa una versión cuadrada u horizontal.";
  }
  if (ratio > LOGO_MAX_RATIO) {
    return `El logo es demasiado alargado. Puede ser hasta ${LOGO_MAX_RATIO} veces más ancho que alto.`;
  }
  if (Math.min(width, height) < LOGO_MIN_SIDE) {
    return `El logo es muy pequeño (${width} × ${height} px). Debe medir al menos ${LOGO_MIN_SIDE} px de ancho y de alto.`;
  }
  return null;
}

/** The size an accepted image is stored at: never taller than `LOGO_MAX_HEIGHT`. */
export function storedLogoSize({ width, height }: LogoSize): LogoSize {
  const scale = Math.min(1, LOGO_MAX_HEIGHT / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
