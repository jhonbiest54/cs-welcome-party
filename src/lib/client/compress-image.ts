/**
 * Compresses an uploaded image file client-side via Canvas to WebP/JPEG
 * before sending it to POST /api/upload-url.
 */
export async function compressImageClient(
  file: File,
  options: { maxLongEdge: number; quality?: number }
): Promise<File> {
  const { maxLongEdge, quality = 0.84 } = options;

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxLongEdge / Math.max(bitmap.width, bitmap.height));
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const tryExport = (mime: "image/webp" | "image/jpeg") =>
      new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), mime, quality)
      );

    let blob = await tryExport("image/webp");
    let ext = "webp";
    let mime: "image/webp" | "image/jpeg" = "image/webp";

    if (!blob || blob.type !== "image/webp") {
      blob = await tryExport("image/jpeg");
      ext = "jpg";
      mime = "image/jpeg";
    }

    if (!blob) return file;

    // Only keep compressed output if it is smaller than original (or original > 1.5MB)
    if (blob.size >= file.size && file.size <= 1.5 * 1024 * 1024) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, "") || "upload";
    return new File([blob], `${baseName}.${ext}`, { type: mime });
  } catch {
    return file;
  }
}
