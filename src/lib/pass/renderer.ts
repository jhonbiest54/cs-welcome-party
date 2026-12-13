import "server-only";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import QRCode from "qrcode";
import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_PASS_DESIGN,
  resolvePassPaletteForSemester,
  SEMESTER_PASS_ACCENTS,
  type PassDesignConfig,
} from "@/lib/pass/design";
import { getPassDesignConfig } from "@/lib/pass/design-server";
import type { Database } from "@/types/database";

type RegistrationRow = Database["public"]["Tables"]["registrations"]["Row"];

let fontsRegistered = false;
const brandBufferCache = new Map<string, Buffer | null>();

function ensureFontsRegistered() {
  if (fontsRegistered) return;
  const fontsDir = path.resolve(process.cwd(), "assets", "fonts");
  const fontFiles = [
    ["PlusJakartaSans-Regular.ttf", "Plus Jakarta Sans"],
    ["PlusJakartaSans-SemiBold.ttf", "Plus Jakarta Sans"],
    ["PlusJakartaSans-Bold.ttf", "Plus Jakarta Sans"],
    ["PlusJakartaSans-ExtraBold.ttf", "Plus Jakarta Sans"],
    ["JetBrainsMono-Regular.ttf", "JetBrains Mono"],
    ["JetBrainsMono-Bold.ttf", "JetBrains Mono"],
  ] as const;

  for (const [file, family] of fontFiles) {
    try {
      GlobalFonts.registerFromPath(path.join(fontsDir, file), family);
    } catch {
      // Fallback to system fonts if a font file fails to load
    }
  }
  fontsRegistered = true;
}

async function loadBrandAsset(filename: string): Promise<Buffer | null> {
  if (brandBufferCache.has(filename)) {
    return brandBufferCache.get(filename) ?? null;
  }
  try {
    const filePath = path.resolve(process.cwd(), "public", "images", "brand", filename);
    const buf = await fs.readFile(filePath);
    brandBufferCache.set(filename, buf);
    return buf;
  } catch {
    brandBufferCache.set(filename, null);
    return null;
  }
}

export async function loadPassDesignAssets(design: PassDesignConfig): Promise<{
  backgroundBuffer: Buffer | null;
  signatureBuffer: Buffer | null;
}> {
  if (!design.backgroundImagePath && !design.signatureImagePath) {
    return { backgroundBuffer: null, signatureBuffer: null };
  }

  const admin = createSupabaseAdminClient();
  const [bgRes, sigRes] = await Promise.all([
    design.backgroundImagePath
      ? admin.storage.from("photos").download(design.backgroundImagePath)
      : Promise.resolve({ data: null, error: null }),
    design.signatureImagePath
      ? admin.storage.from("photos").download(design.signatureImagePath)
      : Promise.resolve({ data: null, error: null }),
  ]);

  const backgroundBuffer =
    !bgRes.error && bgRes.data ? Buffer.from(await bgRes.data.arrayBuffer()) : null;
  const signatureBuffer =
    !sigRes.error && sigRes.data ? Buffer.from(await sigRes.data.arrayBuffer()) : null;

  return { backgroundBuffer, signatureBuffer };
}

export function generatePassHash(
  regId: string,
  fullName: string,
  saltHex?: string
): string {
  const { PASS_SECRET } = getServerEnv();
  const salt = saltHex ?? crypto.randomBytes(8).toString("hex");
  const payload = `${regId.trim().toUpperCase()}:${fullName.trim().toUpperCase()}:${salt}`;
  return crypto.createHmac("sha256", PASS_SECRET).update(payload).digest("hex");
}

/**
 * Generates a deterministic HMAC-SHA256 visual seal tied to the pass hash,
 * card version, and issuance timestamp for tamper-evident verification strips.
 */
export function generatePassVisualSeal(
  regId: string,
  passHash: string,
  cardVersion: number,
  issuedIso: string
): string {
  const { PASS_SECRET } = getServerEnv();
  const payload = `${regId.trim().toUpperCase()}:${passHash.toLowerCase()}:v${cardVersion}:${issuedIso}`;
  return crypto.createHmac("sha256", PASS_SECRET).update(payload).digest("hex");
}

function drawRoundedRect(
  ctx: ReturnType<ReturnType<typeof createCanvas>["getContext"]>,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "CS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return `rgba(251, 191, 36, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

async function renderAwkumVipEmeraldGoldPng(params: {
  regId: string;
  fullName: string;
  program: string;
  semester: number;
  section: string;
  departmentName: string;
  eventTitle: string;
  dateLine: string;
  venueLine: string;
  passHash: string;
  cardVersion?: number;
  visualSeal?: string;
  photoBuffer: Buffer | null;
  design?: PassDesignConfig;
  backgroundBuffer?: Buffer | null;
  signatureBuffer?: Buffer | null;
}): Promise<Buffer> {
  ensureFontsRegistered();

  const design = params.design ?? DEFAULT_PASS_DESIGN;
  const palette = resolvePassPaletteForSemester(design, params.semester);
  const isLight = palette.isLight;
  const hasSemesterOverride =
    Boolean(design.semesterColorMode) && Boolean(SEMESTER_PASS_ACCENTS[params.semester]);
  const useEmeraldPhotoBg =
    design.themePreset === "awkum_vip_emerald_gold" &&
    !design.customBgPrimary &&
    !design.customBgSecondary &&
    !hasSemesterOverride;

  const W = 800;
  const H = 1200;
  const DPR = 3; // 2400x3600 ultra-crisp print-ready output
  const canvas = createCanvas(W * DPR, H * DPR);
  const ctx = canvas.getContext("2d");
  ctx.scale(DPR, DPR);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const isDefaultGold =
    design.themePreset === "awkum_vip_emerald_gold" &&
    !design.customAccent &&
    !hasSemesterOverride;

  const createGoldFoilGrad = (x0: number, y0: number, x1: number, y1: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    if (isDefaultGold) {
      g.addColorStop(0, "#C59B27");
      g.addColorStop(0.35, "#F3E2A9");
      g.addColorStop(0.65, "#D4AF37");
      g.addColorStop(1, "#AA7F1B");
    } else if (isLight && !design.customAccent && !hasSemesterOverride) {
      // Rich high-contrast bronze-gold + preset accent gradient for crisp visibility on white paper
      const midTone =
        design.themePreset === "white_royal_gold"
          ? "#065F46"
          : palette.accentStrong;
      g.addColorStop(0, "#78350F");
      g.addColorStop(0.35, "#B45309");
      g.addColorStop(0.68, midTone);
      g.addColorStop(1, "#5C2D0C");
    } else if (isLight && hasSemesterOverride) {
      g.addColorStop(0, palette.accentStrong);
      g.addColorStop(0.5, palette.accent);
      g.addColorStop(1, palette.accentStrong);
    } else {
      g.addColorStop(0, palette.accentStrong);
      g.addColorStop(0.35, isLight ? palette.accent : palette.accentSoft);
      g.addColorStop(0.65, palette.accent);
      g.addColorStop(1, palette.accentStrong);
    }
    return g;
  };

  // 1. Clean Outer Margin Gradient (nothing outside the gold frame except smooth gradient)
  const outerBg = ctx.createLinearGradient(0, 0, W, H);
  outerBg.addColorStop(0, palette.bgStart);
  outerBg.addColorStop(0.5, palette.bgMid);
  outerBg.addColorStop(1, palette.bgEnd);
  ctx.fillStyle = outerBg;
  ctx.fillRect(0, 0, W, H);

  // Clip Official VIP Background Artwork / Security Pattern strictly INSIDE the outer gold border
  const frameX = 34;
  const frameY = 37;
  const frameW = W - 68;
  const frameH = H - 74;

  let drewEmeraldPhoto = false;
  if (useEmeraldPhotoBg) {
    const bgBuf = await loadBrandAsset("vip-emerald-bg.jpg");
    if (bgBuf) {
      try {
        const bgAsset = await loadImage(bgBuf);
        ctx.save();
        drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 4);
        ctx.clip();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bgAsset, 0, 0, W, H);
        ctx.restore();
        drewEmeraldPhoto = true;
      } catch {
        drewEmeraldPhoto = false;
      }
    }
  }

  if (!drewEmeraldPhoto) {
    // Composite the EXACT extracted waves, circuits, building silhouette & corner-bracket frame from bg design.jpeg
    const [goldOverlayBuf, techOverlayBuf] = await Promise.all([
      loadBrandAsset("vip-overlay-gold.png"),
      loadBrandAsset("vip-overlay-tech.png"),
    ]);

    ctx.save();
    drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 4);
    ctx.clip();

    // Subtle corner ambient glow matching selected preset
    const cornerGlowTop = ctx.createRadialGradient(W * 0.88, 120, 10, W * 0.88, 120, 360);
    cornerGlowTop.addColorStop(0, hexToRgba(palette.accentStrong, isLight ? 0.09 : 0.24));
    cornerGlowTop.addColorStop(1, hexToRgba(palette.bgStart, 0));
    ctx.fillStyle = cornerGlowTop;
    ctx.fillRect(frameX, frameY, frameW, frameH);

    const cornerGlowBot = ctx.createRadialGradient(W * 0.12, H - 130, 10, W * 0.12, H - 130, 340);
    cornerGlowBot.addColorStop(0, hexToRgba(palette.accent, isLight ? 0.07 : 0.18));
    cornerGlowBot.addColorStop(1, hexToRgba(palette.bgEnd, 0));
    ctx.fillStyle = cornerGlowBot;
    ctx.fillRect(frameX, frameY, frameW, frameH);

    const drawTintedMask = async (
      buf: Buffer | null,
      fill: string | CanvasGradient,
      alpha: number
    ) => {
      if (!buf) return;
      try {
        const maskImg = await loadImage(buf);
        const tmp = createCanvas(W * DPR, H * DPR);
        const tctx = tmp.getContext("2d");
        tctx.scale(DPR, DPR);
        tctx.imageSmoothingEnabled = true;
        tctx.imageSmoothingQuality = "high";
        tctx.drawImage(maskImg, 0, 0, W, H);
        tctx.globalCompositeOperation = "source-in";
        tctx.fillStyle = fill;
        tctx.fillRect(0, 0, W, H);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.drawImage(tmp, 0, 0, W, H);
        ctx.restore();
      } catch {
        // Ignore broken overlay
      }
    };

    const techGrad = ctx.createLinearGradient(0, 0, W, H);
    if (isLight) {
      techGrad.addColorStop(0, palette.accentStrong);
      techGrad.addColorStop(0.5, hasSemesterOverride ? palette.accent : "#0F172A");
      techGrad.addColorStop(1, hasSemesterOverride ? palette.accentStrong : "#78350F");
    } else {
      techGrad.addColorStop(0, palette.accentSoft);
      techGrad.addColorStop(1, palette.accent);
    }

    await drawTintedMask(
      techOverlayBuf,
      techGrad,
      isLight ? 0.76 : 0.62
    );
    await drawTintedMask(
      goldOverlayBuf,
      createGoldFoilGrad(0, 0, W, H),
      isLight ? 1 : 0.95
    );

    ctx.restore();
  }

  // Crisp metallic foil outer frame edge so clipped border is razor-sharp
  ctx.strokeStyle = createGoldFoilGrad(frameX, frameY, frameX + frameW, frameY + frameH);
  ctx.lineWidth = 2.2;
  drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 4);
  ctx.stroke();

  // Clip optional custom watermark & security micro-watermark inside the inner gold border
  ctx.save();
  drawRoundedRect(ctx, 44, 44, W - 88, H - 88, 6);
  ctx.clip();

  // Optional custom background watermark image with zoom & X/Y offset
  if (params.backgroundBuffer) {
    try {
      const bgImg = await loadImage(params.backgroundBuffer);
      const maxDim = 540;
      const baseScale = Math.min(maxDim / bgImg.width, maxDim / bgImg.height);
      const userScale = Math.min(2.5, Math.max(0.4, design.backgroundScale ?? 1));
      const scale = baseScale * userScale;
      const dw = bgImg.width * scale;
      const dh = bgImg.height * scale;
      const offsetX = Math.min(400, Math.max(-400, design.backgroundOffsetX ?? 0));
      const offsetY = Math.min(500, Math.max(-500, design.backgroundOffsetY ?? 0));
      ctx.save();
      ctx.globalAlpha = Math.min(0.35, Math.max(0.03, design.backgroundOpacity ?? 0.12));
      ctx.drawImage(
        bgImg,
        (W - dw) / 2 + offsetX,
        (H - dh) / 2 - 20 + offsetY,
        dw,
        dh
      );
      ctx.restore();
    } catch {
      // Ignore corrupt/unreadable background watermark
    }
  }

  // Student-bound diagonal anti-copy micro-watermark
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 6);
  ctx.fillStyle = hexToRgba(
    isLight ? palette.accentStrong : palette.accent,
    isLight ? 0.065 : 0.045
  );
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.textAlign = "center";
  const shortName = params.fullName.trim().toUpperCase().slice(0, 20);
  for (let wy = -520; wy <= 520; wy += 130) {
    ctx.fillText(
      `AWKUM CS 2026 · ${params.regId} · ${shortName} · OFFICIAL VIP PASS`,
      0,
      wy
    );
  }
  ctx.restore();
  ctx.restore();

  // Top-Left AWKUM Crest & Top-Right CS Shield
  if (design.showCrestLogo) {
    const [awkumBuf, csBuf] = await Promise.all([
      loadBrandAsset(isLight ? "awkum-crest.png" : "awkum-crest-dark.png"),
      loadBrandAsset(isLight ? "cs-awkum-badge-light.png" : "cs-awkum-badge.png"),
    ]);

    const drawCrestBadge = async (
      buf: Buffer | null,
      lx: number,
      ly: number,
      backdrop: string
    ) => {
      if (!buf) return;
      try {
        const logo = await loadImage(buf);
        if (isLight) {
          // Rounded-square white badge with crisp metallic gold border for White/Light print themes
          const size = 80;
          const radius = 18;
          const pad = 6;
          const x0 = lx - size / 2;
          const y0 = ly - size / 2;

          ctx.save();
          ctx.shadowColor = "rgba(15, 23, 42, 0.12)";
          ctx.shadowBlur = 10;
          ctx.shadowOffsetY = 3;
          drawRoundedRect(ctx, x0, y0, size, size, radius);
          ctx.fillStyle = "#FFFFFF";
          ctx.fill();
          ctx.restore();

          ctx.save();
          drawRoundedRect(ctx, x0, y0, size, size, radius);
          ctx.clip();
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(logo, x0 + pad, y0 + pad, size - pad * 2, size - pad * 2);
          ctx.restore();

          ctx.strokeStyle = createGoldFoilGrad(x0, y0, x0 + size, y0 + size);
          ctx.lineWidth = 2.4;
          drawRoundedRect(ctx, x0, y0, size, size, radius);
          ctx.stroke();
        } else {
          // Circular dark seal with metallic gold ring for Dark VIP themes
          const r = 41;
          const pad = 5;
          ctx.save();
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.fillStyle = backdrop;
          ctx.fill();
          ctx.clip();
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(logo, lx - r + pad, ly - r + pad, (r - pad) * 2, (r - pad) * 2);
          ctx.restore();

          ctx.strokeStyle = createGoldFoilGrad(lx - r, ly - r, lx + r, ly + r);
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = hexToRgba(palette.accent, 0.35);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(lx, ly, r + 4, 0, Math.PI * 2);
          ctx.stroke();
        }
      } catch {
        // Ignore broken brand image
      }
    };

    await Promise.all([
      drawCrestBadge(awkumBuf, 104, 120, isLight ? "#FFFFFF" : "#081C17"),
      drawCrestBadge(csBuf, W - 104, 120, isLight ? "#FFFFFF" : "#081C17"),
    ]);
  }

  // Center Top Label
  ctx.textAlign = "center";
  ctx.fillStyle = isLight ? "#334155" : "#E2E8F0";
  ctx.font = 'bold 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText("DEPARTMENT OF COMPUTER SCIENCE • AWKUM", W / 2, 78, W - 260);

  // Brushed Foil Pill Badge
  const pillW = 276;
  const pillH = 34;
  const pillX = W / 2 - pillW / 2;
  const pillY = 94;
  ctx.fillStyle = createGoldFoilGrad(pillX, pillY, pillX + pillW, pillY + pillH);
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 17);
  ctx.fill();

  ctx.fillStyle = isLight ? "#FFFFFF" : "#051310";
  ctx.font = '800 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    (design.badgeText || "OFFICIAL VIP ENTRY PASS").toUpperCase(),
    W / 2,
    pillY + 22,
    pillW - 24
  );

  // Event Main Title in Brushed Metallic Foil with subtle 3D drop-shadow
  ctx.save();
  ctx.shadowColor = isLight ? "rgba(15, 23, 42, 0.14)" : "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = isLight ? 4 : 10;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = isLight ? 2 : 4;
  ctx.fillStyle = createGoldFoilGrad(W / 2 - 220, 155, W / 2 + 220, 275);
  ctx.font = '800 36px "Plus Jakarta Sans", sans-serif';
  ctx.fillText("AWKUM CS", W / 2, 180, W - 120);
  ctx.fillText("WELCOME & FAREWELL", W / 2, 224, W - 120);
  ctx.fillText("PARTY 2026", W / 2, 268, W - 120);
  ctx.restore();

  // Circular Avatar / Initials Badge
  const cx = W / 2;
  const cy = 366;
  const radius = 68;

  // Soft outer aura
  const avatarAura = ctx.createRadialGradient(cx, cy, radius * 0.6, cx, cy, radius + 26);
  avatarAura.addColorStop(0, hexToRgba(palette.accent, isLight ? 0.18 : 0.3));
  avatarAura.addColorStop(1, hexToRgba(palette.accent, 0));
  ctx.fillStyle = avatarAura;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 26, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = isLight ? "#FAF8F5" : "#081C17";
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  if (params.photoBuffer) {
    try {
      const img = await loadImage(params.photoBuffer);
      const scale = Math.max(
        (radius * 2) / img.width,
        (radius * 2) / img.height
      );
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
    } catch {
      ctx.fillStyle = isLight ? palette.accentStrong : palette.accentSoft;
      ctx.font = '800 44px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(getInitials(params.fullName), cx, cy + 16);
    }
  } else {
    ctx.fillStyle = isLight ? palette.accentStrong : palette.accentSoft;
    ctx.font = '800 46px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(getInitials(params.fullName), cx, cy + 16);
  }
  ctx.restore();

  // Thick Brushed Metallic Ring
  ctx.strokeStyle = createGoldFoilGrad(cx - radius, cy - radius, cx + radius, cy + radius);
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Verified Checkmark Badge
  ctx.fillStyle = isLight ? palette.accent : "#F3E2A9";
  ctx.beginPath();
  ctx.arc(cx + 48, cy + 48, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isLight ? "#FFFFFF" : "#051310";
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.strokeStyle = isLight ? "#FFFFFF" : "#051310";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(cx + 40, cy + 48);
  ctx.lineTo(cx + 46, cy + 54);
  ctx.lineTo(cx + 57, cy + 41);
  ctx.stroke();

  // Uppercase Student Full Name
  ctx.fillStyle = palette.textPrimary;
  ctx.font = '800 34px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.fullName.toUpperCase(), W / 2, 476, W - 120);

  // 5a. Glassmorphic ID + Program/Semester/Section Pill
  ctx.fillStyle = isLight ? "rgba(255, 255, 255, 0.9)" : "rgba(8, 28, 23, 0.72)";
  ctx.strokeStyle = createGoldFoilGrad(84, 498, W - 84, 536);
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 84, 498, W - 168, 38, 19);
  ctx.fill();
  ctx.stroke();

  // Subtle inner top highlight
  ctx.strokeStyle = isLight ? "rgba(255, 255, 255, 0.9)" : "rgba(243, 226, 169, 0.22)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(106, 500);
  ctx.lineTo(W - 106, 500);
  ctx.stroke();

  ctx.fillStyle = palette.textSecondary;
  ctx.font = 'bold 15px "JetBrains Mono", monospace';
  ctx.fillText(
    `ID: ${params.regId}  •  ${params.program.toUpperCase()} - SEMESTER ${params.semester} (${params.section})`,
    W / 2,
    522,
    W - 200
  );

  // 5b. Glassmorphic 2-Line Event Details Box
  ctx.fillStyle = isLight ? "rgba(255, 255, 255, 0.9)" : "rgba(8, 28, 23, 0.72)";
  ctx.strokeStyle = createGoldFoilGrad(84, 556, W - 84, 644);
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 84, 556, W - 168, 88, 16);
  ctx.fill();
  ctx.stroke();

  // Subtle inner top highlight
  ctx.strokeStyle = isLight ? "rgba(255, 255, 255, 0.9)" : "rgba(243, 226, 169, 0.22)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(102, 558);
  ctx.lineTo(W - 102, 558);
  ctx.stroke();

  const drawCenteredLabelValue = (label: string, value: string, y: number) => {
    ctx.font = 'bold 18px "Plus Jakarta Sans", sans-serif';
    const labelW = ctx.measureText(label).width;
    const valueW = ctx.measureText(value).width;
    const totalW = Math.min(labelW + valueW, W - 208);
    const startX = W / 2 - totalW / 2;
    ctx.save();
    ctx.textAlign = "left";
    ctx.fillStyle = isLight ? palette.accentStrong : palette.accent;
    ctx.fillText(label, startX, y);
    ctx.fillStyle = palette.textPrimary;
    ctx.fillText(value, startX + labelW, y, Math.max(120, W - 208 - labelW));
    ctx.restore();
  };

  drawCenteredLabelValue("DATE & TIME: ", params.dateLine.toUpperCase(), 592);
  drawCenteredLabelValue("VENUE: ", params.venueLine.toUpperCase(), 624);

  // 5c. Enlarged Centered White QR Box with Outer Aura
  const qrBoxSize = 312;
  const qrSize = 276;
  const qrTop = 668;
  const qrBuffer = await QRCode.toBuffer(params.passHash, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: qrSize * DPR,
    color: {
      dark: "#051310",
      light: "#ffffff",
    },
  });
  const qrImg = await loadImage(qrBuffer);

  ctx.save();
  ctx.shadowColor = hexToRgba(palette.accent, isLight ? 0.22 : 0.28);
  ctx.shadowBlur = 24;
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = createGoldFoilGrad(
    W / 2 - qrBoxSize / 2,
    qrTop,
    W / 2 + qrBoxSize / 2,
    qrTop + qrBoxSize
  );
  ctx.lineWidth = 2.5;
  drawRoundedRect(ctx, W / 2 - qrBoxSize / 2, qrTop, qrBoxSize, qrBoxSize, 18);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.drawImage(qrImg, W / 2 - qrSize / 2, qrTop + (qrBoxSize - qrSize) / 2, qrSize, qrSize);

  // Security Key / Seal / Verification Line
  const shortKey = params.passHash.slice(0, 10).toUpperCase();
  const shortSeal = (params.visualSeal ?? params.passHash).slice(0, 8).toUpperCase();
  const cardVersion = params.cardVersion ?? 1;

  ctx.fillStyle = palette.textMuted;
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.fillText(
    `KEY: ${shortKey}  •  SEAL: ${shortSeal}  •  VERIFICATION: V${cardVersion} - LIVE VERIFIED`,
    W / 2,
    1012,
    W - 140
  );

  // Miniature Security Barcode Strip
  const bitSource = `${params.passHash}${shortSeal}`;
  const barWidth = 5;
  const barGap = 2;
  const totalBars = 52;
  const startBarX = W / 2 - (totalBars * (barWidth + barGap)) / 2;
  for (let b = 0; b < totalBars; b++) {
    const ch = bitSource.charCodeAt(b % bitSource.length);
    const active = (ch + b) % 2 === 0;
    ctx.fillStyle = active
      ? hexToRgba(palette.accent, 0.85)
      : hexToRgba(palette.textMuted, 0.32);
    ctx.fillRect(
      startBarX + b * (barWidth + barGap),
      1028,
      barWidth,
      active ? 14 : 9
    );
  }

  // Official Footer Pill
  ctx.fillStyle = isLight ? "rgba(255, 255, 255, 0.9)" : "rgba(12, 32, 26, 0.72)";
  ctx.strokeStyle = hexToRgba(palette.accent, 0.45);
  ctx.lineWidth = 1.2;
  drawRoundedRect(ctx, 84, 1068, W - 168, 40, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.textSecondary;
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.fillText(
    (
      design.footerNote ||
      "OFFICIAL CS DEPT PASS  •  VALID FOR SINGLE ENTRY  •  NON-TRANSFERABLE"
    ).toUpperCase(),
    W / 2,
    1093,
    W - 200
  );

  // Bottom Authorization Caption
  ctx.fillStyle = palette.textMuted;
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillText(
    "AUTHORIZED BY DEPARTMENT OF COMPUTER SCIENCE, AWKUM  •  2026",
    W / 2,
    1138,
    W - 140
  );

  return canvas.toBuffer("image/png");
}


export async function renderPassCardPng(params: {
  regId: string;
  fullName: string;
  program: string;
  semester: number;
  section: string;
  departmentName: string;
  eventTitle: string;
  dateLine: string;
  venueLine: string;
  passHash: string;
  cardVersion?: number;
  visualSeal?: string;
  photoBuffer: Buffer | null;
  design?: PassDesignConfig;
  backgroundBuffer?: Buffer | null;
  signatureBuffer?: Buffer | null;
}): Promise<Buffer> {
  ensureFontsRegistered();

  const design = params.design ?? DEFAULT_PASS_DESIGN;
  const palette = resolvePassPaletteForSemester(design, params.semester);
  if (
    design.themePreset === "awkum_vip_emerald_gold" ||
    design.useVipFrameStyle ||
    design.semesterColorMode ||
    palette.isLight
  ) {
    return renderAwkumVipEmeraldGoldPng(params);
  }


  const W = 800;
  const H = 1200;
  const DPR = 3; // 2400x3600 ultra-crisp print-ready output
  const canvas = createCanvas(W * DPR, H * DPR);
  const ctx = canvas.getContext("2d");
  ctx.scale(DPR, DPR);

  // VIP rich gradient background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, palette.bgStart);
  bg.addColorStop(0.5, palette.bgMid);
  bg.addColorStop(1, palette.bgEnd);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Top-right VIP radial glow
  const glowTop = ctx.createRadialGradient(W * 0.78, 170, 20, W * 0.78, 170, 440);
  glowTop.addColorStop(0, hexToRgba(palette.accent, palette.isLight ? 0.16 : 0.24));
  glowTop.addColorStop(0.55, hexToRgba(palette.accentStrong, 0.07));
  glowTop.addColorStop(1, hexToRgba(palette.bgStart, 0));
  ctx.fillStyle = glowTop;
  ctx.fillRect(0, 0, W, H);

  // Bottom-left depth glow
  const glowBottom = ctx.createRadialGradient(W * 0.2, H * 0.85, 20, W * 0.2, H * 0.85, 380);
  glowBottom.addColorStop(0, hexToRgba(palette.accent, palette.isLight ? 0.1 : 0.14));
  glowBottom.addColorStop(1, hexToRgba(palette.bgEnd, 0));
  ctx.fillStyle = glowBottom;
  ctx.fillRect(0, 0, W, H);

  // Clip decorative layers strictly inside inner frame
  ctx.save();
  drawRoundedRect(ctx, 32, 32, W - 64, H - 64, 30);
  ctx.clip();

  // Optional custom background watermark image with zoom & X/Y offset
  if (params.backgroundBuffer) {
    try {
      const bgImg = await loadImage(params.backgroundBuffer);
      const maxDim = 540;
      const baseScale = Math.min(maxDim / bgImg.width, maxDim / bgImg.height);
      const userScale = Math.min(2.5, Math.max(0.4, design.backgroundScale ?? 1));
      const scale = baseScale * userScale;
      const dw = bgImg.width * scale;
      const dh = bgImg.height * scale;
      const offsetX = Math.min(400, Math.max(-400, design.backgroundOffsetX ?? 0));
      const offsetY = Math.min(500, Math.max(-500, design.backgroundOffsetY ?? 0));
      ctx.save();
      ctx.globalAlpha = Math.min(0.35, Math.max(0.03, design.backgroundOpacity ?? 0.12));
      ctx.drawImage(
        bgImg,
        (W - dw) / 2 + offsetX,
        (H - dh) / 2 - 20 + offsetY,
        dw,
        dh
      );
      ctx.restore();
    } catch {
      // Ignore corrupt/unreadable background watermark
    }
  }

  // Subtle dot grid
  ctx.fillStyle = palette.isLight
    ? "rgba(15, 23, 42, 0.045)"
    : "rgba(255, 255, 255, 0.04)";
  for (let y = 44; y < H - 40; y += 28) {
    for (let x = 44; x < W - 40; x += 28) {
      ctx.beginPath();
      ctx.arc(x, y, 1.25, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Guilloche security wave mesh
  ctx.strokeStyle = hexToRgba(palette.accent, palette.isLight ? 0.09 : 0.065);
  ctx.lineWidth = 1.2;
  for (let wave = 0; wave < 12; wave++) {
    ctx.beginPath();
    const baseY = 90 + wave * 92;
    for (let x = 32; x <= W - 32; x += 12) {
      const y = baseY + Math.sin(x * 0.018 + wave * 0.65) * 18;
      if (x === 32) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Student-bound diagonal anti-copy micro-watermark
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 6);
  ctx.fillStyle = palette.isLight
    ? "rgba(15, 23, 42, 0.045)"
    : "rgba(255, 255, 255, 0.035)";
  ctx.font = 'bold 14px "JetBrains Mono", monospace';
  ctx.textAlign = "center";
  const shortName = params.fullName.trim().toUpperCase().slice(0, 20);
  for (let wy = -520; wy <= 520; wy += 120) {
    ctx.fillText(
      `AWKUM CS 2026 · ${params.regId} · ${shortName} · DO NOT DUPLICATE`,
      0,
      wy
    );
  }
  ctx.restore();
  ctx.restore();

  // Outer 3D metallic gradient frame + inner glass bevel
  const frameGrad = ctx.createLinearGradient(24, 24, W - 24, H - 24);
  frameGrad.addColorStop(0, palette.accent);
  frameGrad.addColorStop(0.5, palette.accentStrong);
  frameGrad.addColorStop(1, palette.accent);
  ctx.strokeStyle = frameGrad;
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 36);
  ctx.stroke();

  ctx.strokeStyle = palette.isLight
    ? "rgba(180, 83, 9, 0.16)"
    : "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 32, 32, W - 64, H - 64, 30);
  ctx.stroke();

  // VIP Corner Accents
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 3;
  const cornerOffsets = [
    [48, 48, 1, 1],
    [W - 48, 48, -1, 1],
    [48, H - 48, 1, -1],
    [W - 48, H - 48, -1, -1],
  ] as const;
  for (const [cx0, cy0, dx, dy] of cornerOffsets) {
    ctx.beginPath();
    ctx.moveTo(cx0, cy0 + dy * 22);
    ctx.lineTo(cx0, cy0);
    ctx.lineTo(cx0 + dx * 22, cy0);
    ctx.stroke();
  }

  // Lanyard slot pill
  ctx.fillStyle = palette.isLight ? "#e2e8f0" : "#050810";
  ctx.strokeStyle = palette.isLight ? "#cbd5e1" : "#334155";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, W / 2 - 64, 46, 128, 16, 8);
  ctx.fill();
  ctx.stroke();

  // Optional University Crest (left) & CS Dept Badge (right)
  if (design.showCrestLogo) {
    const [awkumBuf, csBuf] = await Promise.all([
      loadBrandAsset("awkum-crest.png"),
      loadBrandAsset("cs-awkum-badge.png"),
    ]);

    const drawRoundedSquareLogo = async (
      buf: Buffer | null,
      lx: number,
      ly: number
    ) => {
      if (!buf) return;
      try {
        const logo = await loadImage(buf);
        const size = 64;
        const radius = 16;
        const pad = 6;
        const x0 = lx - size / 2;
        const y0 = ly - size / 2;

        ctx.save();
        drawRoundedRect(ctx, x0, y0, size, size, radius);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.clip();
        ctx.drawImage(
          logo,
          x0 + pad,
          y0 + pad,
          size - pad * 2,
          size - pad * 2
        );
        ctx.restore();

        ctx.strokeStyle = palette.accent;
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, x0, y0, size, size, radius);
        ctx.stroke();
      } catch {
        // Ignore broken brand image
      }
    };

    await Promise.all([
      drawRoundedSquareLogo(awkumBuf, 94, 108),
      drawRoundedSquareLogo(csBuf, W - 94, 108),
    ]);
  }

  // Center VIP Badge Pill
  ctx.textAlign = "center";
  ctx.fillStyle = hexToRgba(palette.accent, palette.isLight ? 0.14 : 0.18);
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 1.8;
  drawRoundedRect(ctx, W / 2 - 140, 80, 280, 32, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.isLight ? palette.accentStrong : palette.accentSoft;
  ctx.font = 'bold 14px "JetBrains Mono", monospace';
  ctx.fillText(
    (design.badgeText || "VIP ENTRY PASS").toUpperCase(),
    W / 2,
    101,
    256
  );

  // Department Label
  ctx.fillStyle = palette.textMuted;
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.fillText(
    `${params.departmentName.toUpperCase()} · AWKUM`,
    W / 2,
    136,
    W - 240
  );

  // Event Title
  ctx.fillStyle = palette.textPrimary;
  ctx.font = '800 25px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.eventTitle, W / 2, 176, W - 110);

  // Circular monogram / portrait badge
  const cx = W / 2;
  const cy = 272;
  const radius = 70;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  const avatarGrad = ctx.createLinearGradient(
    cx - radius,
    cy - radius,
    cx + radius,
    cy + radius
  );
  avatarGrad.addColorStop(0, "#1e293b");
  avatarGrad.addColorStop(0.5, "#0f172a");
  avatarGrad.addColorStop(1, "#1e1b4b");
  ctx.fillStyle = avatarGrad;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  if (params.photoBuffer) {
    try {
      const img = await loadImage(params.photoBuffer);
      const scale = Math.max(
        (radius * 2) / img.width,
        (radius * 2) / img.height
      );
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
    } catch {
      ctx.fillStyle = palette.accent;
      ctx.font = '800 46px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(getInitials(params.fullName), cx, cy + 16);
    }
  } else {
    ctx.fillStyle = palette.accent;
    ctx.font = '800 48px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(getInitials(params.fullName), cx, cy + 17);
  }
  ctx.restore();

  // 3D VIP Gradient Ring
  const ringGrad = ctx.createLinearGradient(
    cx - radius,
    cy - radius,
    cx + radius,
    cy + radius
  );
  ringGrad.addColorStop(0, palette.accentSoft);
  ringGrad.addColorStop(0.5, palette.accent);
  ringGrad.addColorStop(1, palette.accentStrong);
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Verified emerald check badge
  ctx.fillStyle = "#10b981";
  ctx.beginPath();
  ctx.arc(cx + 49, cy + 49, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = palette.bgStart;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(cx + 41, cy + 49);
  ctx.lineTo(cx + 47, cy + 55);
  ctx.lineTo(cx + 58, cy + 42);
  ctx.stroke();

  // Uppercase Student Name
  ctx.fillStyle = palette.textPrimary;
  ctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.fullName.toUpperCase(), W / 2, 384, W - 120);

  // Monospace Reg ID + Program pill
  ctx.fillStyle = palette.panelBg;
  ctx.strokeStyle = palette.panelBorder;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 96, 404, W - 192, 40, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.textSecondary;
  ctx.font = 'bold 18px "JetBrains Mono", monospace';
  ctx.fillText(
    `${params.regId} · ${params.program.toUpperCase()} - Sem ${params.semester} (${params.section})`,
    W / 2,
    430,
    W - 220
  );

  // Event Date, Time, Venue & VIP Metadata Box
  const metaItems = [design.batchLabel, design.gateLabel]
    .map((v) => v?.trim())
    .filter(Boolean);
  const metaLine = metaItems.join("  ·  ");

  ctx.fillStyle = palette.panelBg;
  ctx.strokeStyle = palette.panelBorder;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 78, 462, W - 156, metaLine ? 116 : 90, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = palette.textPrimary;
  ctx.font = 'bold 21px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.dateLine, W / 2, 496, W - 196);

  ctx.fillStyle = palette.textSecondary;
  ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.venueLine, W / 2, 526, W - 196);

  if (metaLine) {
    ctx.fillStyle = palette.isLight ? palette.accentStrong : palette.accent;
    ctx.font = 'bold 13px "JetBrains Mono", monospace';
    ctx.fillText(metaLine.toUpperCase(), W / 2, 558, W - 196);
  }

  // Crisp HiDPI QR Container encoding ONLY 64-hex pass_hash
  const qrTop = metaLine ? 604 : 584;
  const qrSize = 304;
  const qrBuffer = await QRCode.toBuffer(params.passHash, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: qrSize * DPR,
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });
  const qrImg = await loadImage(qrBuffer);

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, W / 2 - 172, qrTop, 344, 344, 26);
  ctx.fill();
  ctx.stroke();

  ctx.drawImage(qrImg, W / 2 - qrSize / 2, qrTop + 20, qrSize, qrSize);

  // Perforated ticket-stub divider
  const dividerY = qrTop + 370;
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = palette.panelBorder;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, dividerY);
  ctx.lineTo(W - 56, dividerY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Deterministic tamper-evident micro-barcode strip
  const sealCode = (params.visualSeal ?? params.passHash).slice(0, 8).toUpperCase();
  const bitSource = `${params.passHash}${sealCode}`;
  const barWidth = 10;
  const totalBars = 48;
  const startX = W / 2 - (totalBars * (barWidth + 2)) / 2;
  for (let b = 0; b < totalBars; b++) {
    const ch = bitSource.charCodeAt(b % bitSource.length);
    const active = (ch + b) % 2 === 0;
    ctx.fillStyle = active
      ? hexToRgba(palette.accent, 0.78)
      : hexToRgba(palette.textMuted, 0.25);
    ctx.fillRect(
      startX + b * (barWidth + 2),
      dividerY + 14,
      barWidth,
      active ? 10 : 5
    );
  }

  // Official Footer Pill
  const footerY = 1054;
  const footerH = 54;
  ctx.fillStyle = palette.isLight
    ? "rgba(15, 23, 42, 0.07)"
    : "rgba(255, 255, 255, 0.08)";
  drawRoundedRect(ctx, 96, footerY, W - 192, footerH, 16);
  ctx.fill();

  ctx.fillStyle = palette.textPrimary;
  ctx.font = 'bold 16px "JetBrains Mono", monospace';
  ctx.fillText(
    (design.footerNote || "OFFICIAL CS DEPT PASS · NON-TRANSFERABLE").toUpperCase(),
    W / 2,
    footerY + 34,
    W - 224
  );

  return canvas.toBuffer("image/png");
}

export async function issueOrRegeneratePassForRegistration(options: {
  registrationId: string;
  adminUserId: string;
  rotateSalt?: boolean;
}): Promise<{ regId: string; cardPath: string; passHash: string }> {
  const admin = createSupabaseAdminClient();

  const [{ data: reg, error: regErr }, { data: settings }, design] = await Promise.all([
    admin
      .from("registrations")
      .select("*")
      .eq("id", options.registrationId)
      .single<RegistrationRow>(),
    admin.from("event_settings").select("*").eq("id", 1).single(),
    getPassDesignConfig(),
  ]);

  if (regErr || !reg) {
    throw new Error("REGISTRATION_NOT_FOUND");
  }

  const [{ backgroundBuffer, signatureBuffer }, photoBuffer] = await Promise.all([
    loadPassDesignAssets(design),
    (async () => {
      if (!reg.photo_path) return null;
      const { data: photoBlob, error: photoErr } = await admin.storage
        .from("photos")
        .download(reg.photo_path);
      if (!photoErr && photoBlob) {
        return Buffer.from(await photoBlob.arrayBuffer());
      }
      return null;
    })(),
  ]);

  const { data: existingPass } = await admin
    .from("passes")
    .select("pass_hash, card_version")
    .eq("registration_id", reg.id)
    .maybeSingle();

  const passHash =
    !options.rotateSalt && existingPass?.pass_hash
      ? existingPass.pass_hash
      : generatePassHash(reg.reg_id, reg.full_name);

  const cardVersion = settings?.card_version ?? 1;
  const dateParts: string[] = [];
  if (settings?.event_date) {
    const d = new Date(settings.event_date);
    dateParts.push(
      Number.isNaN(d.getTime())
        ? settings.event_date
        : new Intl.DateTimeFormat("en-PK", {
            timeZone: "Asia/Karachi",
            day: "numeric",
            month: "short",
            year: "numeric",
          }).format(d)
    );
  } else {
    dateParts.push("17 Dec 2026");
  }
  if (settings?.doors_open_time) dateParts.push(settings.doors_open_time);
  const dateLine = dateParts.join(" · ");
  const venueLine = settings?.venue || "To be announced soon";

  const nowIso = new Date().toISOString();
  const visualSeal = generatePassVisualSeal(
    reg.reg_id,
    passHash,
    cardVersion,
    nowIso
  );

  const pngBuffer = await renderPassCardPng({
    regId: reg.reg_id,
    fullName: reg.full_name,
    program: reg.program,
    semester: reg.semester,
    section: reg.section,
    departmentName:
      settings?.department_name ?? "Department of Computer Science",
    eventTitle: settings?.event_title ?? "AWKUM CS Welcome & Farewell Party 2026",
    dateLine,
    venueLine,
    passHash,
    cardVersion,
    visualSeal,
    photoBuffer,
    design,
    backgroundBuffer,
    signatureBuffer,
  });

  const cardPath = `passes/${reg.reg_id}-v${cardVersion}-${crypto.randomUUID().slice(0, 8)}.png`;
  const { error: uploadErr } = await admin.storage
    .from("cards")
    .upload(cardPath, pngBuffer, {
      contentType: "image/png",
      upsert: false,
    });

  if (uploadErr) {
    throw new Error(`CARD_UPLOAD_FAILED: ${uploadErr.message}`);
  }

  const { error: passErr } = await admin.from("passes").upsert(
    {
      registration_id: reg.id,
      pass_hash: passHash,
      card_path: cardPath,
      card_version: cardVersion,
      issued_at: nowIso,
      revoked: false,
    },
    { onConflict: "registration_id" }
  );
  if (passErr) {
    throw new Error(`PASS_UPSERT_FAILED: ${passErr.message}`);
  }

  const { error: updErr } = await admin
    .from("registrations")
    .update({
      status: "approved",
      reject_reason: null,
      verified_by: options.adminUserId,
      verified_at: nowIso,
    })
    .eq("id", reg.id);

  if (updErr) {
    throw new Error(`REG_UPDATE_FAILED: ${updErr.message}`);
  }

  return { regId: reg.reg_id, cardPath, passHash };
}
