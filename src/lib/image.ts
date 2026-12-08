export type PhotoKind = "document" | "scene";

/**
 * How much each kind of photo is shrunk before it is stored. A factura keeps
 * its resolution so the number and the signature stay readable; photos of the
 * receiver and the goods are only visual proof and can be smaller.
 */
export const PHOTO_PRESETS: Record<PhotoKind, { maxSide: number; quality: number }> = {
  document: { maxSide: 1600, quality: 0.6 },
  scene: { maxSide: 1280, quality: 0.6 },
};

/** The image in a file, turned the way its EXIF data says. Throws if it isn't one. */
export async function decodeImage(blob: Blob): Promise<CanvasImageSource & { width: number; height: number }> {
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    // Older Safari: fall back to an <img> element.
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

/** Downscales and re-encodes an image as JPEG, so uploads are fast on mobile data. */
export async function compressImage(
  blob: Blob,
  maxSide: number,
  quality: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const source = await decodeImage(blob);
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
  const width = Math.round(source.width * scale);
  const height = Math.round(source.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(source, 0, 0, width, height);
  if ("close" in source) source.close();

  const out = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
  if (!out) throw new Error("No se pudo procesar la foto.");
  return { blob: out, width, height };
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
