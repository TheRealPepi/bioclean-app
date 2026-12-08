import { LOGO_MAX_BYTES, logoProblem, storedLogoSize } from "../../convex/lib/logo";
import type { Id } from "../../convex/_generated/dataModel";
import { decodeImage } from "./image";

/** What the file picker offers. An SVG has no size in pixels to check. */
export const LOGO_ACCEPT = "image/png,image/jpeg,image/webp";

/** Of the file as chosen, before it is shrunk. */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type PreparedLogo = { blob: Blob; width: number; height: number };

/**
 * Checks the image someone chose as the company's logo (`convex/lib/logo.ts`)
 * and shrinks it to the size it is stored at. A JPEG stays a JPEG; anything
 * else becomes a PNG, which keeps a transparent background.
 */
export async function prepareLogo(file: Blob): Promise<PreparedLogo | { problem: string }> {
  if (!LOGO_ACCEPT.split(",").includes(file.type)) {
    return { problem: "Usa una imagen PNG, JPG o WebP." };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { problem: "La imagen es demasiado pesada. Usa una de menos de 10 MB." };
  }

  let source: Awaited<ReturnType<typeof decodeImage>>;
  try {
    source = await decodeImage(file);
  } catch {
    return { problem: "No se pudo leer la imagen. Prueba con otro archivo." };
  }
  const problem = logoProblem(source);
  if (problem) return { problem };

  const { width, height } = storedLogoSize(source);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  if ("close" in source) source.close();

  const jpeg = file.type === "image/jpeg";
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, jpeg ? "image/jpeg" : "image/png", 0.92),
  );
  if (!blob) return { problem: "No se pudo procesar la imagen. Prueba con otro archivo." };
  if (blob.size > LOGO_MAX_BYTES) {
    return { problem: "El logo es demasiado pesado. Usa una versión más sencilla o en JPG." };
  }
  return { blob, width, height };
}

/** Sends a prepared logo to the URL `companies.generateLogoUploadUrl` gave. */
export async function uploadLogo(url: string, blob: Blob): Promise<Id<"_storage">> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": blob.type },
    body: blob,
  });
  if (!response.ok) throw new Error(`Upload failed: ${response.status}`);
  const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
  return storageId;
}
