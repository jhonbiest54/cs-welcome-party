/**
 * Compresses an uploaded image file client-side via Canvas to WebP/JPEG
 * before sending it to POST /api/upload-url.
 * When `centerFace` is true, uses native FaceDetector when available and
 * falls back to a fast 64x64 skin-tone + upper-portrait centroid detector
 * so faces stay centered across all mobile & desktop browsers.
 */
function detectPortraitCentroid(
  bitmap: ImageBitmap
): { cx: number; cy: number } {
  const sampleSize = 64;
  const c = document.createElement("canvas");
  c.width = sampleSize;
  c.height = sampleSize;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { cx: bitmap.width / 2, cy: bitmap.height * 0.34 };

  ctx.drawImage(bitmap, 0, 0, sampleSize, sampleSize);
  const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);

  let sumX = 0;
  let sumY = 0;
  let weightSum = 0;

  // Scan upper 78% where head/face normally sits
  const maxY = Math.floor(sampleSize * 0.78);
  for (let y = 2; y < maxY; y++) {
    for (let x = 2; x < sampleSize - 2; x++) {
      const idx = (y * sampleSize + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      // Broad skin-tone chrominance heuristic (works across light to deep tones)
      const isSkin =
        r > 60 &&
        g > 40 &&
        b > 20 &&
        r > g &&
        r > b &&
        Math.abs(r - g) > 10 &&
        r - b > 15;

      if (isSkin) {
        // Weight slightly higher toward center-X and upper-middle-Y
        const centerBias = 1.2 - Math.abs(x / sampleSize - 0.5);
        const w = Math.max(0.2, centerBias);
        sumX += x * w;
        sumY += y * w;
        weightSum += w;
      }
    }
  }

  if (weightSum < 8) {
    return { cx: bitmap.width / 2, cy: bitmap.height * 0.34 };
  }

  const normX = sumX / weightSum / sampleSize;
  const normY = sumY / weightSum / sampleSize;
  return {
    cx: normX * bitmap.width,
    cy: normY * bitmap.height,
  };
}

export async function compressImageClient(
  file: File,
  options: {
    maxLongEdge: number;
    quality?: number;
    centerFace?: boolean;
    maxBytes?: number;
  }
): Promise<File> {
  const {
    maxLongEdge,
    quality = 0.78,
    centerFace = false,
    maxBytes = 550 * 1024,
  } = options;

  try {
    const bitmap = await createImageBitmap(file);
    let sx = 0;
    let sy = 0;
    let sw = bitmap.width;
    let sh = bitmap.height;

    if (centerFace) {
      const side = Math.min(bitmap.width, bitmap.height);
      let { cx, cy } = detectPortraitCentroid(bitmap);

      const FaceDet = (
        window as unknown as {
          FaceDetector?: new (opts?: {
            fastMode?: boolean;
            maxDetectedFaces?: number;
          }) => {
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
            cy = box.y + box.height * 0.48;
          }
        } catch {
          // Keep skin-tone centroid fallback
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

    const tryExport = (mime: "image/webp" | "image/jpeg", q: number) =>
      new Promise<Blob | null>((resolve) =>
        canvas.toBlob((blob) => resolve(blob), mime, q)
      );

    const qualitySteps = Array.from(
      new Set([quality, 0.68, 0.58].filter((q) => q <= quality))
    );

    let blob: Blob | null = null;
    let ext = "webp";
    let mime: "image/webp" | "image/jpeg" = "image/webp";

    for (const q of qualitySteps) {
      let candidate = await tryExport("image/webp", q);
      let candidateExt = "webp";
      let candidateMime: "image/webp" | "image/jpeg" = "image/webp";

      if (!candidate || candidate.type !== "image/webp") {
        candidate = await tryExport("image/jpeg", q);
        candidateExt = "jpg";
        candidateMime = "image/jpeg";
      }

      if (!candidate) continue;
      blob = candidate;
      ext = candidateExt;
      mime = candidateMime;

      if (candidate.size <= maxBytes) {
        break;
      }
    }

    if (!blob) return file;

    if (!centerFace && blob.size >= file.size && file.size <= maxBytes) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, "") || "upload";
    return new File([blob], `${baseName}.${ext}`, { type: mime });
  } catch {
    return file;
  }
}
