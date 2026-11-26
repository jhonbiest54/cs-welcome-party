/**
 * Compresses an uploaded image file client-side via Canvas to WebP/JPEG
 * before sending it to POST /api/upload-url.
 * When `centerFace` is true, detects the face via FaceDetector (when available)
 * or uses an upper-third portrait bias so faces stay centered in circular avatars.
 */
export async function compressImageClient(
  file: File,
  options: { maxLongEdge: number; quality?: number; centerFace?: boolean }
): Promise<File> {
  const { maxLongEdge, quality = 0.72, centerFace = false } = options;

  try {
    const bitmap = await createImageBitmap(file);
    let sx = 0;
    let sy = 0;
    let sw = bitmap.width;
    let sh = bitmap.height;

    if (centerFace) {
      const side = Math.min(bitmap.width, bitmap.height);
      let cx = bitmap.width / 2;
      let cy = bitmap.height * 0.36; // Natural upper-third portrait bias

      const FaceDet = (
        window as unknown as {
          FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => {
            detect: (
              src: ImageBitmap
            ) => Promise<Array<{ boundingBox: DOMRectReadOnly }>>;
          };
        }
      ).FaceDetector;

      if (FaceDet) {
        try {
          const detector = new FaceDet({ fastMode: true, maxDetectedFaces: 1 });
          const faces = await detector.detect(bitmap);
          if (faces[0]?.boundingBox) {
            const box = faces[0].boundingBox;
            cx = box.x + box.width / 2;
            cy = box.y + box.height / 2;
          }
        } catch {
          // Use upper-third portrait bias fallback
        }
      }

      sx = Math.max(0, Math.min(bitmap.width - side, cx - side / 2));
      sy = Math.max(0, Math.min(bitmap.height - side, cy - side / 2));
      sw = side;
      sh = side;
    }

    const scale = Math.min(1, maxLongEdge / Math.max(sw, sh));
    const targetW = Math.max(1, Math.round(sw * scale));
    const targetH = Math.max(1, Math.round(sh * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, targetW, targetH);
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

    if (!centerFace && blob.size >= file.size && file.size <= 1.5 * 1024 * 1024) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, "") || "upload";
    return new File([blob], `${baseName}.${ext}`, { type: mime });
  } catch {
    return file;
  }
}
