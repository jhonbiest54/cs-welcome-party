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
  resolvePassPalette,
  type PassDesignConfig,
} from "@/lib/pass/design";
import { getPassDesignConfig } from "@/lib/pass/design-server";
import type { Database } from "@/types/database";

type RegistrationRow = Database["public"]["Tables"]["registrations"]["Row"];

let fontsRegistered = false;
const brandBufferCache = new Map<string, { buf: Buffer; mtimeMs: number } | null>();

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
    const cached = brandBufferCache.get(filename);
    try {
      const assetPath = path.resolve(process.cwd(), "public", "images", "brand", filename);
      const stat = await fs.stat(assetPath);
      if (cached && cached.mtimeMs === stat.mtimeMs) {
        return cached.buf;
      }
    } catch {
      // Fall through to reload asset below
    }
  }
  try {
    const filePath = path.resolve(process.cwd(), "public", "images", "brand", filename);
    const stat = await fs.stat(filePath);
    const buf = await fs.readFile(filePath);
    brandBufferCache.set(filename, { buf, mtimeMs: stat.mtimeMs });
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
  const palette = resolvePassPalette(design);
  const isLight = palette.isLight;
  const isPureWhiteEmerald = design.themePreset === "white_emerald_gold";
  const useEmeraldPhotoBg =
    design.themePreset === "awkum_vip_emerald_gold" &&
    !design.customBgPrimary &&
    !design.customBgSecondary;

  const W = 800;
  const H = 1200;
  const DPR = 4; // 3200x4800 ultra-crisp 4K print-ready output
  const canvas = createCanvas(W * DPR, H * DPR);
  const ctx = canvas.getContext("2d");
  ctx.scale(DPR, DPR);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const isDefaultGold =
    design.themePreset === "awkum_vip_emerald_gold" && !design.customAccent;

  const createCopperEmeraldGrad = (x0: number, y0: number, x1: number, y1: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, "#9C6418");
    g.addColorStop(0.35, "#B27C24");
    g.addColorStop(0.65, "#0D6345");
    g.addColorStop(1, "#084A32");
    return g;
  };

  const createGoldFoilGrad = (x0: number, y0: number, x1: number, y1: number) => {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    if (isDefaultGold) {
      g.addColorStop(0, "#C59B27");
      g.addColorStop(0.35, "#F3E2A9");
      g.addColorStop(0.65, "#D4AF37");
      g.addColorStop(1, "#AA7F1B");
    } else if (isPureWhiteEmerald && !design.customAccent) {
      g.addColorStop(0, "#8A5810");
      g.addColorStop(0.35, "#B27C24");
      g.addColorStop(0.68, "#9C6418");
      g.addColorStop(1, "#7A4C0C");
    } else if (isLight && !design.customAccent) {
      // Rich high-contrast bronze-gold + preset accent gradient for crisp visibility on white paper
      const midTone =
        design.themePreset === "white_royal_gold"
          ? "#065F46"
          : palette.accentStrong;
      g.addColorStop(0, "#78350F");
      g.addColorStop(0.35, "#B45309");
      g.addColorStop(0.68, midTone);
      g.addColorStop(1, "#5C2D0C");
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

  // Frame bounds strictly inside 800x1200 logical (2400x3600 physical at DPR=3)
  const frameX = 34;
  const frameY = 37;
  const frameW = W - 68;
  const frameH = H - 74;

  const traceConcaveFrame = (
    x: number,
    y: number,
    w: number,
    h: number,
    cornerR: number
  ) => {
    const l = x;
    const r = x + w;
    const t = y;
    const b = y + h;
    ctx.beginPath();
    ctx.moveTo(l + cornerR, t);
    ctx.lineTo(r - cornerR, t);
    ctx.arc(r, t, cornerR, Math.PI, Math.PI * 0.5, true);
    ctx.lineTo(r, b - cornerR);
    ctx.arc(r, b, cornerR, Math.PI * 1.5, Math.PI, true);
    ctx.lineTo(l + cornerR, b);
    ctx.arc(l, b, cornerR, 0, Math.PI * 1.5, true);
    ctx.lineTo(l, t + cornerR);
    ctx.arc(l, t, cornerR, Math.PI * 0.5, 0, true);
    ctx.closePath();
  };

  // Clip all background glows, building silhouette, waves & circuits strictly inside frame
  ctx.save();
  if (isLight && !isPureWhiteEmerald) {
    ctx.beginPath();
    ctx.rect(frameX, frameY, frameW, frameH);
  } else {
    traceConcaveFrame(
      isPureWhiteEmerald ? frameX + 8 : frameX,
      isPureWhiteEmerald ? frameY + 8 : frameY,
      isPureWhiteEmerald ? frameW - 16 : frameW,
      isPureWhiteEmerald ? frameH - 16 : frameH,
      isPureWhiteEmerald ? 21 : 24
    );
  }
  ctx.clip();

  if (useEmeraldPhotoBg) {
    // Rich emerald interior depth + crimson corner glows + warm title halo (vector/gradient, zero raster blur)
    const innerEmerald = ctx.createLinearGradient(0, frameY, 0, frameY + frameH);
    innerEmerald.addColorStop(0, "#051612");
    innerEmerald.addColorStop(0.5, "#0A2B21");
    innerEmerald.addColorStop(1, "#04100D");
    ctx.fillStyle = innerEmerald;
    ctx.fillRect(frameX, frameY, frameW, frameH);

    const centerSpot = ctx.createRadialGradient(W / 2, 540, 20, W / 2, 540, 380);
    centerSpot.addColorStop(0, "rgba(19, 66, 55, 0.55)");
    centerSpot.addColorStop(1, "rgba(10, 43, 33, 0)");
    ctx.fillStyle = centerSpot;
    ctx.fillRect(frameX, frameY, frameW, frameH);

    const crimsonTR = ctx.createRadialGradient(W * 0.9, 110, 10, W * 0.9, 110, 380);
    crimsonTR.addColorStop(0, "rgba(136, 24, 36, 0.42)");
    crimsonTR.addColorStop(1, "rgba(136, 24, 36, 0)");
    ctx.fillStyle = crimsonTR;
    ctx.fillRect(frameX, frameY, frameW, frameH);

    const crimsonBL = ctx.createRadialGradient(W * 0.1, H - 120, 10, W * 0.1, H - 120, 360);
    crimsonBL.addColorStop(0, "rgba(128, 28, 34, 0.36)");
    crimsonBL.addColorStop(1, "rgba(128, 28, 34, 0)");
    ctx.fillStyle = crimsonBL;
    ctx.fillRect(frameX, frameY, frameW, frameH);

    const titleHalo = ctx.createRadialGradient(W / 2, 225, 10, W / 2, 225, 270);
    titleHalo.addColorStop(0, "rgba(212, 175, 55, 0.14)");
    titleHalo.addColorStop(1, "rgba(212, 175, 55, 0)");
    ctx.fillStyle = titleHalo;
    ctx.fillRect(frameX, frameY, frameW, frameH);
  } else if (!isPureWhiteEmerald) {
    // Subtle corner ambient glow matching selected Light/Colored preset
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
  }

  // 2. Crisp Vector Architectural Silhouette of AWKUM Admin Building (dark VIP themes only; omitted on light/white print passes so QR prints spotless)
  if (!isLight) {
    ctx.save();
    ctx.fillStyle = useEmeraldPhotoBg
      ? "rgba(82, 183, 148, 0.06)"
      : hexToRgba(palette.accent, 0.06);
    // Central pediment roof
    ctx.beginPath();
    ctx.moveTo(248, 804);
    ctx.lineTo(400, 738);
    ctx.lineTo(552, 804);
    ctx.closePath();
    ctx.fill();
    // Entablature & wings cornice
    ctx.fillRect(254, 804, 292, 18);
    ctx.fillRect(88, 824, 624, 14);
    // Left & Right 2-story building wings
    ctx.fillRect(96, 838, 158, 240);
    ctx.fillRect(546, 838, 158, 240);
    // 4 Classical Portico Columns
    for (const colX of [272, 326, 456, 510]) {
      ctx.fillRect(colX, 822, 18, 256);
      ctx.fillRect(colX - 4, 822, 26, 8);
      ctx.fillRect(colX - 4, 1070, 26, 8);
    }
    // Subtle recessed portico wall & arched entrance + wing window cutouts
    ctx.fillRect(352, 822, 96, 130);
    ctx.beginPath();
    ctx.arc(400, 965, 42, Math.PI, 0);
    ctx.lineTo(442, 1078);
    ctx.lineTo(358, 1078);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = useEmeraldPhotoBg
      ? "rgba(5, 22, 18, 0.35)"
      : hexToRgba(palette.bgMid, isLight ? 0.55 : 0.35);
    for (let row = 0; row < 2; row++) {
      const wy = 864 + row * 72;
      for (let col = 0; col < 3; col++) {
        ctx.fillRect(118 + col * 42, wy, 22, 42);
        ctx.fillRect(568 + col * 42, wy, 22, 42);
      }
    }
    ctx.restore();
  }

  // 3. Vector Cyber Tech Circuit Traces, 45-degree Bends, Circular Terminal Nodes & Micro-Grids
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (isPureWhiteEmerald) {
    // High-contrast bold saturated emerald (#084E35) & bronze-gold (#8A5810) traces with SOLID circular nodes
    const emeraldSolid = "#084E35";
    const bronzeSolid = "#8A5810";
    ctx.lineWidth = 2.0;

    // 4x6 crisp micro-grid matrices cleanly positioned on left & right flanks outside center pill boxes
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 4; c++) {
        if ((r + c) % 2 === 0 || r === 2) {
          ctx.fillStyle = emeraldSolid;
          ctx.fillRect(62 + c * 9, 368 + r * 9, 5, 5);
          ctx.fillRect(W - 95 + c * 9, 398 + r * 9, 5, 5);
        }
        if ((r * 2 + c) % 3 !== 0) {
          ctx.fillStyle = bronzeSolid;
          ctx.fillRect(56 + c * 8, 666 + r * 9, 5, 5);
          ctx.fillRect(W - 98 + c * 8, 740 + r * 9, 5, 5);
        }
      }
    }

    const whiteFlankTraces: Array<{ tone: "emerald" | "bronze"; pts: Array<[number, number]> }> = [
      // Left upper flank (above identity pill box)
      { tone: "bronze", pts: [[frameX + 8, 228], [108, 228], [108, 198]] },
      { tone: "bronze", pts: [[frameX + 8, 412], [74, 412], [116, 370], [116, 286]] },
      { tone: "emerald", pts: [[frameX + 8, 434], [86, 434], [148, 372], [148, 326]] },
      { tone: "bronze", pts: [[frameX + 8, 456], [96, 456], [174, 378], [174, 352]] },
      { tone: "emerald", pts: [[frameX + 8, 478], [108, 478], [146, 440], [186, 440]] },
      // Left mid margin strictly left of x=80 pills, then lower flank below y=655
      { tone: "emerald", pts: [[frameX + 8, 536], [56, 536], [76, 556], [76, 622]] },
      { tone: "bronze", pts: [[frameX + 8, 578], [58, 578], [58, 650], [92, 684], [164, 684]] },
      { tone: "emerald", pts: [[frameX + 8, 606], [72, 606], [72, 668], [114, 710], [178, 710]] },
      { tone: "bronze", pts: [[frameX + 8, 636], [60, 636], [96, 672], [96, 746]] },
      // Right upper flank
      { tone: "emerald", pts: [[W - frameX - 8, 386], [W - 76, 386], [W - 118, 428], [W - 154, 428]] },
      { tone: "bronze", pts: [[W - frameX - 8, 412], [W - 88, 412], [W - 134, 458], [W - 178, 458]] },
      { tone: "emerald", pts: [[W - frameX - 8, 438], [W - 72, 438], [W - 112, 478], [W - 160, 478]] },
      // Right mid margin & lower flank strictly clear of center pills
      { tone: "bronze", pts: [[W - frameX - 8, 548], [W - 60, 548], [W - 76, 564], [W - 76, 646], [W - 154, 724], [W - 196, 724]] },
      { tone: "emerald", pts: [[W - frameX - 8, 582], [W - 68, 582], [W - 102, 616], [W - 102, 744], [W - 170, 744]] },
      { tone: "bronze", pts: [[W - frameX - 8, 618], [W - 64, 618], [W - 122, 676], [W - 122, 782]] },
      { tone: "emerald", pts: [[W - frameX - 8, 648], [W - 58, 648], [W - 82, 672], [W - 82, 868]] },
    ];

    for (const trace of whiteFlankTraces) {
      const col = trace.tone === "emerald" ? emeraldSolid : bronzeSolid;
      ctx.strokeStyle = col;
      ctx.beginPath();
      trace.pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.stroke();

      const [ex, ey] = trace.pts[trace.pts.length - 1];
      ctx.beginPath();
      ctx.arc(ex, ey, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
    }
  } else {
    const circuitColor = useEmeraldPhotoBg
      ? "rgba(82, 183, 148, 0.38)"
      : hexToRgba(
          isLight ? palette.accentStrong : palette.accentSoft,
          isLight ? 0.58 : 0.46
        );
    const gridColor = useEmeraldPhotoBg
      ? "rgba(82, 183, 148, 0.20)"
      : hexToRgba(
          isLight ? palette.accentStrong : palette.accent,
          isLight ? 0.32 : 0.24
        );
    const nodeCoreColor = useEmeraldPhotoBg ? "#061B15" : palette.bgMid;

    ctx.strokeStyle = circuitColor;
    ctx.fillStyle = gridColor;
    ctx.lineWidth = isLight ? 1.65 : 1.55;

    // Left & Right crisp 4x6 technical micro-grid matrix accents
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 4; c++) {
        if ((r + c) % 2 === 0 || r === 2) {
          ctx.fillRect(62 + c * 9, 366 + r * 9, 5, 5);
          ctx.fillRect(W - 95 + c * 9, 396 + r * 9, 5, 5);
        }
        if ((r * 2 + c) % 3 !== 0) {
          ctx.fillRect(72 + c * 9, 646 + r * 9, 5, 5);
          ctx.fillRect(W - 108 + c * 9, 738 + r * 9, 5, 5);
        }
      }
    }

    // Orthogonal + 45-degree diagonal PCB traces strictly inside frame margins
    const pcbTraces: Array<Array<[number, number]>> = [
      // Left upper flank
      [[frameX + 4, 240], [108, 240], [108, 198]],
      [[frameX + 4, 412], [74, 412], [114, 372], [114, 294]],
      [[frameX + 4, 434], [86, 434], [148, 372], [148, 326]],
      [[frameX + 4, 456], [96, 456], [174, 378], [174, 352]],
      [[frameX + 4, 480], [108, 480], [148, 440], [186, 440]],
      // Left mid/lower flank
      [[frameX + 4, 524], [112, 524], [156, 568], [202, 568]],
      [[frameX + 4, 548], [98, 548], [134, 584], [192, 584]],
      [[frameX + 4, 574], [82, 574], [114, 606], [176, 606]],
      [[frameX + 4, 602], [68, 602], [96, 630], [96, 706]],
      [[frameX + 4, 632], [58, 632], [74, 648], [74, 728]],
      // Right upper/mid flank
      [[W - frameX - 4, 386], [W - 76, 386], [W - 118, 428], [W - 154, 428]],
      [[W - frameX - 4, 410], [W - 88, 410], [W - 134, 456], [W - 178, 456]],
      [[W - frameX - 4, 436], [W - 72, 436], [W - 112, 476], [W - 158, 476]],
      // Right lower flank
      [[W - frameX - 4, 548], [W - 116, 548], [W - 160, 592], [W - 202, 592]],
      [[W - frameX - 4, 572], [W - 104, 572], [W - 144, 612], [W - 188, 612]],
      [[W - frameX - 4, 598], [W - 88, 598], [W - 128, 638], [W - 128, 722]],
      [[W - frameX - 4, 624], [W - 74, 624], [W - 102, 652], [W - 102, 782]],
      [[W - frameX - 4, 652], [W - 62, 652], [W - 82, 672], [W - 82, 868]],
    ];

    for (const pts of pcbTraces) {
      ctx.beginPath();
      pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.stroke();

      const [ex, ey] = pts[pts.length - 1];
      ctx.beginPath();
      ctx.arc(ex, ey, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = nodeCoreColor;
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();

  // 4. Razor-Sharp Continuous Vector Guilloche Wave Ribbons (Top-Right & Bottom-Left)
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = isPureWhiteEmerald ? 0.96 : isLight ? 1.08 : 1.15;

  const goldRibbonGrad = isPureWhiteEmerald
    ? (() => {
        const g = ctx.createLinearGradient(420, 35, W - 30, 350);
        g.addColorStop(0, "#B27C24");
        g.addColorStop(0.55, "#9C6418");
        g.addColorStop(1, "#8A5810");
        return g;
      })()
    : createGoldFoilGrad(240, 30, W - 30, H - 30);
  const crimsonWaveColor = isPureWhiteEmerald
    ? "#0D6345"
    : useEmeraldPhotoBg
      ? "rgba(190, 75, 75, 0.48)"
      : hexToRgba(palette.accentStrong, isLight ? 0.56 : 0.44);

  // Helper to draw a twisted multi-strand Bezier guilloche ribbon with subtle outer-strand feathering
  const drawGuillocheStrands = (
    count: number,
    strokeStyle: string | CanvasGradient,
    alpha: number,
    computePoints: (i: number) => [number, number, number, number, number, number, number, number]
  ) => {
    ctx.save();
    ctx.strokeStyle = strokeStyle;
    for (let i = 0; i < count; i++) {
      const midDist = Math.abs(i / Math.max(1, count - 1) - 0.5) * 2;
      ctx.globalAlpha = alpha * (1 - midDist * 0.22);
      const [x0, y0, cx1, cy1, cx2, cy2, x1, y1] = computePoints(i);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(cx1, cy1, cx2, cy2, x1, y1);
      ctx.stroke();
    }
    ctx.restore();
  };

  if (isPureWhiteEmerald) {
    // Rich antique gold (#B27C24 / #9C6418) top-right ribbon strictly right of top header text
    drawGuillocheStrands(24, goldRibbonGrad, 0.84, (i) => {
      const t = i / 23;
      return [
        558 + t * 82,
        frameY + 6,
        595 + t * 38,
        125 - t * 42,
        712 - t * 55,
        72 + t * 112,
        W - frameX - 6,
        182 + t * 160,
      ];
    });
    drawGuillocheStrands(18, "#B27C24", 0.68, (i) => {
      const t = i / 17;
      return [
        588 + t * 92,
        frameY + 6,
        622 - t * 30,
        158 - t * 36,
        665 + t * 52,
        110 + t * 72,
        W - frameX - 6,
        122 + t * 142,
      ];
    });

    // Vivid saturated emerald (#0D6345, #074A32) & antique gold bottom-left ribbon strictly clear of KEY & AUTHORIZED text
    drawGuillocheStrands(24, "#0D6345", 0.86, (i) => {
      const t = i / 23;
      return [
        frameX + 6,
        836 + t * 162,
        100 + t * 44,
        972 - t * 62,
        114 - t * 32,
        1100 - t * 52,
        192 - t * 102,
        H - frameY - 6,
      ];
    });
    drawGuillocheStrands(16, "#B27C24", 0.72, (i) => {
      const t = i / 15;
      return [
        frameX + 6,
        898 + t * 142,
        116 - t * 32,
        1012 - t * 40,
        86 + t * 38,
        1078 + t * 34,
        166 - t * 84,
        H - frameY - 6,
      ];
    });
    drawGuillocheStrands(12, "#074A32", 0.62, (i) => {
      const t = i / 11;
      return [
        frameX + 6,
        866 + t * 150,
        108 + t * 32,
        990 - t * 42,
        98 - t * 24,
        1092 - t * 32,
        178 - t * 90,
        H - frameY - 6,
      ];
    });
  } else {
    // Top-Right Gold Ribbon Sweep (consistent balanced 4K vector placement across all themes)
    drawGuillocheStrands(
      20,
      goldRibbonGrad,
      useEmeraldPhotoBg ? 0.50 : isLight ? 0.64 : 0.55,
      (i) => {
        const t = i / 19;
        return [
          335 + t * 145,
          frameY - 4,
          445 + t * 60,
          122 - t * 44,
          695 - t * 80,
          65 + t * 115,
          W - frameX + 6,
          180 + t * 165,
        ];
      }
    );

    // Top-Right Counter-Twisting Crimson/Accent Ribbon
    drawGuillocheStrands(16, crimsonWaveColor, isLight ? 0.82 : 0.76, (i) => {
      const t = i / 15;
      return [
        475 + t * 160,
        frameY - 4,
        570 - t * 55,
        160 - t * 40,
        635 + t * 65,
        112 + t * 72,
        W - frameX + 6,
        115 + t * 145,
      ];
    });

    // Bottom-Left Gold Ribbon Sweep
    drawGuillocheStrands(
      20,
      goldRibbonGrad,
      useEmeraldPhotoBg ? 0.50 : isLight ? 0.64 : 0.55,
      (i) => {
        const t = i / 19;
        return [
          frameX - 6,
          835 + t * 170,
          104 + t * 62,
          975 - t * 70,
          132 - t * 45,
          1105 - t * 58,
          325 - t * 190,
          H - frameY + 4,
        ];
      }
    );

    // Bottom-Left Counter-Twisting Crimson/Accent Ribbon
    drawGuillocheStrands(16, crimsonWaveColor, isLight ? 0.82 : 0.76, (i) => {
      const t = i / 15;
      return [
        frameX - 6,
        898 + t * 150,
        130 - t * 42,
        1015 - t * 45,
        95 + t * 52,
        1078 + t * 38,
        265 - t * 140,
        H - frameY + 4,
      ];
    });
  }
  ctx.restore();

  // Close outer frame clip before drawing borders
  ctx.restore();

  // 5. Razor-Sharp Double-Line Vector Border (Outer Square + Inner Concave on all light print themes; Double Concave on dark VIP & pure #FFFFFF)
  const foilBorderGrad = isPureWhiteEmerald
    ? createCopperEmeraldGrad(frameX, frameY, frameX + frameW, frameY + frameH)
    : createGoldFoilGrad(frameX, frameY, frameX + frameW, frameY + frameH);
  const innerBorderGrad = isPureWhiteEmerald
    ? createCopperEmeraldGrad(frameX + 8, frameY + frameH, frameX + frameW - 8, frameY + 8)
    : foilBorderGrad;

  ctx.save();
  ctx.strokeStyle = foilBorderGrad;

  if (isLight && !isPureWhiteEmerald) {
    // Straight crisp square outer perimeter border + inner parallel concave bracket line
    ctx.lineCap = "square";
    ctx.lineJoin = "miter";
    ctx.lineWidth = 2.4;
    ctx.strokeRect(frameX, frameY, frameW, frameH);
  } else {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = isPureWhiteEmerald ? 2.5 : 2.2;
    traceConcaveFrame(frameX, frameY, frameW, frameH, 24);
    ctx.stroke();
  }

  const inset = 8;
  ctx.strokeStyle = innerBorderGrad;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = isPureWhiteEmerald ? 1.55 : isLight ? 1.5 : 1.35;
  traceConcaveFrame(
    frameX + inset,
    frameY + inset,
    frameW - inset * 2,
    frameH - inset * 2,
    isLight && !isPureWhiteEmerald ? 18 : 21
  );
  ctx.stroke();
  ctx.restore();

  // Clip optional custom watermark & security micro-watermark strictly inside inner concave border
  ctx.save();
  traceConcaveFrame(
    frameX + inset + 2,
    frameY + inset + 2,
    frameW - (inset + 2) * 2,
    frameH - (inset + 2) * 2,
    20
  );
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

  // Student-bound diagonal anti-copy micro-watermark (omitted on pure #FFFFFF zero-texture print preset)
  if (!isPureWhiteEmerald) {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-Math.PI / 6);
    ctx.fillStyle = hexToRgba(
      isLight ? palette.accentStrong : palette.accent,
      isLight ? 0.08 : 0.045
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
  }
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
        if (isLight && !isPureWhiteEmerald) {
          // Rounded-square white badge with crisp metallic gold border for White/Light print themes
          const size = 82;
          const radius = 18;
          const pad = 3;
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
          // Circular seal with metallic ring (pure #FFFFFF backdrop for pure white print; deep emerald for Dark VIP)
          const r = 42;
          const pad = 4;
          ctx.save();
          if (isPureWhiteEmerald) {
            ctx.shadowColor = "rgba(8, 74, 50, 0.14)";
            ctx.shadowBlur = 10;
            ctx.shadowOffsetY = 2;
          }
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.fillStyle = backdrop;
          ctx.fill();
          ctx.restore();

          ctx.save();
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.clip();
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(logo, lx - r + pad, ly - r + pad, (r - pad) * 2, (r - pad) * 2);
          ctx.restore();

          ctx.strokeStyle = isPureWhiteEmerald
            ? createCopperEmeraldGrad(lx - r, ly - r, lx + r, ly + r)
            : createGoldFoilGrad(lx - r, ly - r, lx + r, ly + r);
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(lx, ly, r, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = isPureWhiteEmerald
            ? "rgba(156, 100, 24, 0.36)"
            : hexToRgba(palette.accent, 0.35);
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
      drawCrestBadge(
        awkumBuf,
        104,
        120,
        isLight ? "#FFFFFF" : useEmeraldPhotoBg ? "#081C17" : palette.bgStart
      ),
      drawCrestBadge(
        csBuf,
        W - 104,
        120,
        isLight ? "#FFFFFF" : useEmeraldPhotoBg ? "#081C17" : palette.bgStart
      ),
    ]);
  }

  // Center Top Label
  ctx.textAlign = "center";
  ctx.fillStyle = isPureWhiteEmerald ? "#0F172A" : isLight ? "#334155" : "#E2E8F0";
  ctx.font = 'bold 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText("DEPARTMENT OF COMPUTER SCIENCE • AWKUM", W / 2, 78, W - 260);

  // Brushed Foil / Emerald-Bronze Pill Badge
  const pillW = 276;
  const pillH = 34;
  const pillX = W / 2 - pillW / 2;
  const pillY = 94;
  if (isPureWhiteEmerald) {
    const pillGrad = ctx.createLinearGradient(pillX, pillY, pillX + pillW, pillY);
    pillGrad.addColorStop(0, "#9C6418");
    pillGrad.addColorStop(0.5, "#1E543E");
    pillGrad.addColorStop(1, "#073E2B");
    ctx.fillStyle = pillGrad;
  } else {
    ctx.fillStyle = createGoldFoilGrad(pillX, pillY, pillX + pillW, pillY + pillH);
  }
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 17);
  ctx.fill();

  ctx.fillStyle = isLight ? "#FFFFFF" : useEmeraldPhotoBg ? "#051310" : palette.bgEnd;
  ctx.font = '800 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    (design.badgeText || "VIP ENTRY PASS").toUpperCase(),
    W / 2,
    pillY + 22,
    pillW - 24
  );

  // Event Main Title in Rich Saturated Typography
  ctx.save();
  ctx.shadowColor = isPureWhiteEmerald
    ? "rgba(15, 23, 42, 0.08)"
    : isLight
      ? "rgba(15, 23, 42, 0.14)"
      : "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = isPureWhiteEmerald ? 2 : isLight ? 4 : 10;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = isPureWhiteEmerald ? 1.5 : isLight ? 2 : 4;
  ctx.font = '800 36px "Plus Jakarta Sans", sans-serif';
  if (isPureWhiteEmerald) {
    const awkumGrad = ctx.createLinearGradient(W / 2 - 130, 150, W / 2 + 130, 185);
    awkumGrad.addColorStop(0, "#073E2B");
    awkumGrad.addColorStop(0.62, "#0A5439");
    awkumGrad.addColorStop(1, "#9C6418");
    ctx.fillStyle = awkumGrad;
    ctx.fillText("AWKUM CS", W / 2, 180, W - 120);

    ctx.fillStyle = "#B5620D";
    ctx.fillText("WELCOME & FAREWELL", W / 2, 224, W - 120);

    ctx.fillStyle = "#0A5439";
    ctx.fillText("PARTY 2026", W / 2, 268, W - 120);
  } else {
    ctx.fillStyle = createGoldFoilGrad(W / 2 - 220, 155, W / 2 + 220, 275);
    ctx.fillText("AWKUM CS", W / 2, 180, W - 120);
    ctx.fillText("WELCOME & FAREWELL", W / 2, 224, W - 120);
    ctx.fillText("PARTY 2026", W / 2, 268, W - 120);
  }
  ctx.restore();

  // Circular Avatar / Initials Badge
  const cx = W / 2;
  const cy = 366;
  const radius = 68;

  // Soft outer aura
  if (!isPureWhiteEmerald) {
    const avatarAura = ctx.createRadialGradient(cx, cy, radius * 0.6, cx, cy, radius + 26);
    avatarAura.addColorStop(0, hexToRgba(palette.accent, isLight ? 0.18 : 0.3));
    avatarAura.addColorStop(1, hexToRgba(palette.accent, 0));
    ctx.fillStyle = avatarAura;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 26, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = isPureWhiteEmerald
    ? "#FFFFFF"
    : isLight
      ? "#FAF8F5"
      : useEmeraldPhotoBg
        ? "#081C17"
        : palette.bgStart;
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
      ctx.fillStyle = isPureWhiteEmerald
        ? "#9C6418"
        : isLight
          ? palette.accentStrong
          : palette.accentSoft;
      ctx.font = '800 44px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(getInitials(params.fullName), cx, cy + 16);
    }
  } else {
    ctx.fillStyle = isPureWhiteEmerald
      ? createGoldFoilGrad(cx - 40, cy - 30, cx + 40, cy + 30)
      : isLight
        ? palette.accentStrong
        : palette.accentSoft;
    ctx.font = '800 46px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(getInitials(params.fullName), cx, cy + 16);
  }
  ctx.restore();

  // Thick Brushed Metallic Ring
  ctx.strokeStyle = isPureWhiteEmerald
    ? createCopperEmeraldGrad(cx - radius, cy - radius, cx + radius, cy + radius)
    : createGoldFoilGrad(cx - radius, cy - radius, cx + radius, cy + radius);
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Verified Checkmark Badge
  ctx.fillStyle = isPureWhiteEmerald ? "#B27C24" : isLight ? palette.accent : "#F3E2A9";
  ctx.beginPath();
  ctx.arc(cx + 48, cy + 48, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isLight ? "#FFFFFF" : useEmeraldPhotoBg ? "#051310" : palette.bgEnd;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.strokeStyle = isLight ? "#FFFFFF" : useEmeraldPhotoBg ? "#051310" : palette.bgEnd;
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

  // 5a. Glassmorphic / Translucent White ID + Program/Semester/Section Pill
  ctx.fillStyle = isPureWhiteEmerald
    ? "rgba(255, 255, 255, 0.94)"
    : isLight
      ? "rgba(255, 255, 255, 0.9)"
      : useEmeraldPhotoBg
        ? "rgba(8, 28, 23, 0.72)"
        : palette.panelBg;
  ctx.strokeStyle = isPureWhiteEmerald
    ? createCopperEmeraldGrad(84, 498, W - 84, 536)
    : createGoldFoilGrad(84, 498, W - 84, 536);
  ctx.lineWidth = isPureWhiteEmerald ? 1.65 : 1.5;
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

  ctx.fillStyle = isPureWhiteEmerald ? "#0F172A" : palette.textSecondary;
  ctx.font = 'bold 15px "JetBrains Mono", monospace';
  ctx.fillText(
    `ID: ${params.regId}  •  ${params.program.toUpperCase()} - SEMESTER ${params.semester} (${params.section})`,
    W / 2,
    522,
    W - 200
  );

  // 5b. Glassmorphic / Print-Ready 2-Line Event Details Box
  if (isPureWhiteEmerald) {
    const boxGrad = ctx.createLinearGradient(84, 556, 84, 644);
    boxGrad.addColorStop(0, "rgba(255, 255, 255, 0.96)");
    boxGrad.addColorStop(1, "rgba(250, 246, 240, 0.95)");
    ctx.fillStyle = boxGrad;
  } else {
    ctx.fillStyle = isLight
      ? "rgba(255, 255, 255, 0.9)"
      : useEmeraldPhotoBg
        ? "rgba(8, 28, 23, 0.72)"
        : palette.panelBg;
  }
  ctx.strokeStyle = createGoldFoilGrad(84, 556, W - 84, 644);
  ctx.lineWidth = isPureWhiteEmerald ? 1.8 : 1.5;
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
    ctx.fillStyle = isPureWhiteEmerald
      ? "#B5620D"
      : isLight
        ? palette.accentStrong
        : palette.accent;
    ctx.fillText(label, startX, y);
    ctx.fillStyle = palette.textPrimary;
    ctx.fillText(value, startX + labelW, y, Math.max(120, W - 208 - labelW));
    ctx.restore();
  };

  drawCenteredLabelValue("DATE & TIME: ", params.dateLine.toUpperCase(), 592);
  drawCenteredLabelValue("VENUE: ", params.venueLine.toUpperCase(), 624);

  // 5c. Enlarged Centered White QR Box with Pure Black High-Contrast Modules
  const qrBoxSize = 312;
  const qrSize = 276;
  const qrTop = 668;
  const qrBuffer = await QRCode.toBuffer(params.passHash, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: qrSize * DPR,
    color: {
      dark: isPureWhiteEmerald || isLight ? "#000000" : "#051310",
      light: "#ffffff",
    },
  });
  const qrImg = await loadImage(qrBuffer);

  ctx.save();
  ctx.shadowColor = isPureWhiteEmerald
    ? "rgba(156, 100, 24, 0.16)"
    : hexToRgba(palette.accent, isLight ? 0.22 : 0.28);
  ctx.shadowBlur = isPureWhiteEmerald ? 18 : 24;
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = createGoldFoilGrad(
    W / 2 - qrBoxSize / 2,
    qrTop,
    W / 2 + qrBoxSize / 2,
    qrTop + qrBoxSize
  );
  ctx.lineWidth = isPureWhiteEmerald ? 2.6 : 2.5;
  drawRoundedRect(ctx, W / 2 - qrBoxSize / 2, qrTop, qrBoxSize, qrBoxSize, 18);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.drawImage(qrImg, W / 2 - qrSize / 2, qrTop + (qrBoxSize - qrSize) / 2, qrSize, qrSize);

  // Security Key / Seal / Verification Line
  const shortKey = params.passHash.slice(0, 10).toUpperCase();
  const shortSeal = (params.visualSeal ?? params.passHash).slice(0, 8).toUpperCase();
  const cardVersion = params.cardVersion ?? 1;

  ctx.fillStyle = isPureWhiteEmerald ? "#0F172A" : palette.textMuted;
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
    ctx.fillStyle = isPureWhiteEmerald
      ? active
        ? b % 3 === 0
          ? "#084E35"
          : "#B27C24"
        : "rgba(15, 23, 42, 0.18)"
      : active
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
  ctx.fillStyle = isPureWhiteEmerald
    ? "rgba(255, 255, 255, 0.94)"
    : isLight
      ? "rgba(255, 255, 255, 0.9)"
      : useEmeraldPhotoBg
        ? "rgba(12, 32, 26, 0.72)"
        : palette.panelBg;
  ctx.strokeStyle = isPureWhiteEmerald
    ? "rgba(156, 100, 24, 0.65)"
    : hexToRgba(palette.accent, 0.45);
  ctx.lineWidth = isPureWhiteEmerald ? 1.4 : 1.2;
  drawRoundedRect(ctx, 84, 1068, W - 168, 40, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isPureWhiteEmerald ? "#0F172A" : palette.textSecondary;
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
  ctx.fillStyle = isPureWhiteEmerald ? "#334155" : palette.textMuted;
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
  return renderAwkumVipEmeraldGoldPng(params);
}

export interface SharedPassRenderContext {
  settings: Database["public"]["Tables"]["event_settings"]["Row"] | null;
  design: PassDesignConfig;
  backgroundBuffer: Buffer | null;
  signatureBuffer: Buffer | null;
}

export async function getSharedPassRenderContext(): Promise<SharedPassRenderContext> {
  const admin = createSupabaseAdminClient();
  const [{ data: settings }, design] = await Promise.all([
    admin.from("event_settings").select("*").eq("id", 1).single(),
    getPassDesignConfig(),
  ]);
  const { backgroundBuffer, signatureBuffer } = await loadPassDesignAssets(design);
  return {
    settings: settings ?? null,
    design,
    backgroundBuffer,
    signatureBuffer,
  };
}

export async function issueOrRegeneratePassForRegistration(options: {
  registrationId: string;
  adminUserId: string;
  rotateSalt?: boolean;
  preloaded?: SharedPassRenderContext;
  prefetchedReg?: RegistrationRow;
  prefetchedPass?: { pass_hash: string; card_version: number } | null;
}): Promise<{ regId: string; cardPath: string; passHash: string; pngBuffer: Buffer }> {
  const admin = createSupabaseAdminClient();

  const [regRes, shared, existingPassRes] = await Promise.all([
    options.prefetchedReg
      ? Promise.resolve({ data: options.prefetchedReg, error: null })
      : admin
          .from("registrations")
          .select("*")
          .eq("id", options.registrationId)
          .single<RegistrationRow>(),
    options.preloaded
      ? Promise.resolve(options.preloaded)
      : getSharedPassRenderContext(),
    options.prefetchedPass !== undefined
      ? Promise.resolve({ data: options.prefetchedPass })
      : admin
          .from("passes")
          .select("pass_hash, card_version")
          .eq("registration_id", options.registrationId)
          .maybeSingle(),
  ]);
  const reg = regRes.data;
  const regErr = regRes.error;
  const { settings, design, backgroundBuffer, signatureBuffer } = shared;

  if (regErr || !reg) {
    throw new Error("REGISTRATION_NOT_FOUND");
  }

  const photoBuffer = await (async () => {
    if (!reg.photo_path) return null;
    const { data: photoBlob, error: photoErr } = await admin.storage
      .from("photos")
      .download(reg.photo_path);
    if (!photoErr && photoBlob) {
      return Buffer.from(await photoBlob.arrayBuffer());
    }
    return null;
  })();

  const existingPass = existingPassRes.data;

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
    dateParts.push("22 Dec 2026");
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
  let uploadErr: { message: string } | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { error: tryErr } = await admin.storage
      .from("cards")
      .upload(cardPath, pngBuffer, {
        contentType: "image/png",
        upsert: attempt > 0,
      });
    if (!tryErr) {
      uploadErr = null;
      break;
    }
    uploadErr = tryErr;
    const msgLower = tryErr.message.toLowerCase();
    if (
      attempt === 0 &&
      (msgLower.includes("exceeded") ||
        msgLower.includes("maximum") ||
        msgLower.includes("size") ||
        msgLower.includes("413"))
    ) {
      await admin.storage
        .updateBucket("cards", {
          public: false,
          fileSizeLimit: 26214400,
          allowedMimeTypes: ["image/png"],
        })
        .catch(() => null);
    }
    if (attempt < 2) {
      await new Promise((resolve) =>
        setTimeout(resolve, attempt === 0 ? 350 : 900)
      );
    }
  }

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

  return { regId: reg.reg_id, cardPath, passHash, pngBuffer };
}
