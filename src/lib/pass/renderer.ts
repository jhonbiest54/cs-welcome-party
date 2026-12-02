import "server-only";
import crypto from "node:crypto";
import path from "node:path";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import QRCode from "qrcode";
import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";

type RegistrationRow = Database["public"]["Tables"]["registrations"]["Row"];

let fontsRegistered = false;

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
}): Promise<Buffer> {
  ensureFontsRegistered();

  const W = 800;
  const H = 1200;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // 3D-inspired deep midnight-indigo gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0f172a");
  bg.addColorStop(0.45, "#111827");
  bg.addColorStop(1, "#050814");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Top-right warm 3D radial glow
  const glowTop = ctx.createRadialGradient(W * 0.78, 180, 20, W * 0.78, 180, 420);
  glowTop.addColorStop(0, "rgba(249, 115, 22, 0.24)");
  glowTop.addColorStop(0.5, "rgba(245, 158, 11, 0.08)");
  glowTop.addColorStop(1, "rgba(15, 23, 42, 0)");
  ctx.fillStyle = glowTop;
  ctx.fillRect(0, 0, W, H);

  // Bottom-left cool indigo depth glow
  const glowBottom = ctx.createRadialGradient(W * 0.2, H * 0.85, 20, W * 0.2, H * 0.85, 380);
  glowBottom.addColorStop(0, "rgba(56, 189, 248, 0.12)");
  glowBottom.addColorStop(1, "rgba(15, 23, 42, 0)");
  ctx.fillStyle = glowBottom;
  ctx.fillRect(0, 0, W, H);

  // Clip decorative dot grid & diagonal anti-copy watermark strictly inside the inner frame
  ctx.save();
  drawRoundedRect(ctx, 32, 32, W - 64, H - 64, 30);
  ctx.clip();

  // Subtle dot grid (inside frame)
  ctx.fillStyle = "rgba(255, 255, 255, 0.045)";
  for (let y = 44; y < H - 40; y += 28) {
    for (let x = 44; x < W - 40; x += 28) {
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Guilloche security wave mesh (harder to AI-clone or edit)
  ctx.strokeStyle = "rgba(249, 115, 22, 0.055)";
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

  // Student-bound diagonal anti-copy micro-watermark (strictly inside frame)
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.PI / 6);
  ctx.fillStyle = "rgba(255, 255, 255, 0.036)";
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

  // Outer 3D gradient frame + inner glass bevel
  const frameGrad = ctx.createLinearGradient(24, 24, W - 24, H - 24);
  frameGrad.addColorStop(0, "#fb923c");
  frameGrad.addColorStop(0.5, "#f97316");
  frameGrad.addColorStop(1, "#ea580c");
  ctx.strokeStyle = frameGrad;
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 36);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 32, 32, W - 64, H - 64, 30);
  ctx.stroke();

  // Lanyard slot pill
  ctx.fillStyle = "#050810";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, W / 2 - 70, 52, 140, 20, 10);
  ctx.fill();
  ctx.stroke();

  // Department pill
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(249, 115, 22, 0.14)";
  ctx.strokeStyle = "#f97316";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, W / 2 - 250, 96, 500, 38, 19);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fed7aa";
  ctx.font = 'bold 16px "JetBrains Mono", monospace';
  ctx.fillText(`${params.departmentName.toUpperCase()} · AWKUM`, W / 2, 120);

  // Event Title (sized cleanly inside card frame)
  ctx.fillStyle = "#ffffff";
  ctx.font = '800 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.eventTitle, W / 2, 180, W - 110);

  // Circular monogram / portrait badge
  const cx = W / 2;
  const cy = 286;
  const radius = 78;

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
      ctx.fillStyle = "#fb923c";
      ctx.font = '800 50px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(getInitials(params.fullName), cx, cy + 17);
    }
  } else {
    ctx.fillStyle = "#fb923c";
    ctx.font = '800 52px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(getInitials(params.fullName), cx, cy + 18);
  }
  ctx.restore();

  // 3D Gradient Ring
  const ringGrad = ctx.createLinearGradient(
    cx - radius,
    cy - radius,
    cx + radius,
    cy + radius
  );
  ringGrad.addColorStop(0, "#fdba74");
  ringGrad.addColorStop(0.5, "#f97316");
  ringGrad.addColorStop(1, "#c2410c");
  ctx.strokeStyle = ringGrad;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Verified emerald check badge
  ctx.fillStyle = "#10b981";
  ctx.beginPath();
  ctx.arc(cx + 54, cy + 54, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#0b1220";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(cx + 46, cy + 54);
  ctx.lineTo(cx + 52, cy + 60);
  ctx.lineTo(cx + 63, cy + 47);
  ctx.stroke();

  // Uppercase Student Name (constrained cleanly inside frame)
  ctx.fillStyle = "#ffffff";
  ctx.font = '800 34px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.fullName.toUpperCase(), W / 2, 416, W - 120);

  // Monospace Reg ID + Program pill
  ctx.fillStyle = "#0f172a";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 110, 440, W - 220, 42, 21);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#e2e8f0";
  ctx.font = 'bold 19px "JetBrains Mono", monospace';
  ctx.fillText(
    `${params.regId} · ${params.program.toUpperCase()} - Sem ${params.semester} (${params.section})`,
    W / 2,
    467
  );

  // Event Date, Time & Venue Box
  ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 96, 504, W - 192, 88, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.font = 'bold 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.dateLine, W / 2, 540);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = '600 19px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.venueLine, W / 2, 574);

  // Larger crisp QR Container encoding ONLY 64-hex pass_hash
  const qrBuffer = await QRCode.toBuffer(params.passHash, {
    errorCorrectionLevel: "H",
    margin: 2,
    width: 312,
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });
  const qrImg = await loadImage(qrBuffer);

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#f97316";
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, W / 2 - 180, 620, 360, 360, 28);
  ctx.fill();
  ctx.stroke();

  ctx.drawImage(qrImg, W / 2 - 156, 644, 312, 312);

  // Cryptographic verification stamp below QR
  const versionTag = params.cardVersion ?? 1;
  const sealCode = (params.visualSeal ?? params.passHash).slice(0, 8).toUpperCase();
  ctx.fillStyle = "#94a3b8";
  ctx.font = 'bold 12px "JetBrains Mono", monospace';
  ctx.fillText(
    `KEY: ${params.passHash.slice(0, 10).toUpperCase()} · SEAL: ${sealCode} · V${versionTag} · LIVE VERIFIED`,
    W / 2,
    1002
  );

  // Deterministic tamper-evident micro-barcode strip tied to passHash & seal bits
  const bitSource = `${params.passHash}${sealCode}`;
  const barWidth = 10;
  const totalBars = 48;
  const startX = W / 2 - (totalBars * (barWidth + 2)) / 2;
  for (let b = 0; b < totalBars; b++) {
    const ch = bitSource.charCodeAt(b % bitSource.length);
    const active = (ch + b) % 2 === 0;
    ctx.fillStyle = active
      ? "rgba(249, 115, 22, 0.72)"
      : "rgba(148, 163, 184, 0.22)";
    ctx.fillRect(
      startX + b * (barWidth + 2),
      1028,
      barWidth,
      active ? 10 : 5
    );
  }

  // Perforated ticket-stub divider
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 1014);
  ctx.lineTo(W - 56, 1014);
  ctx.stroke();
  ctx.setLineDash([]);

  // Clean Official Footer Pill
  ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
  drawRoundedRect(ctx, 110, 1054, W - 220, 54, 16);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = 'bold 17px "JetBrains Mono", monospace';
  ctx.fillText("OFFICIAL CS DEPT PASS · NON-TRANSFERABLE", W / 2, 1088);

  return canvas.toBuffer("image/png");
}

export async function issueOrRegeneratePassForRegistration(options: {
  registrationId: string;
  adminUserId: string;
  rotateSalt?: boolean;
}): Promise<{ regId: string; cardPath: string; passHash: string }> {
  const admin = createSupabaseAdminClient();

  const [{ data: reg, error: regErr }, { data: settings }] = await Promise.all([
    admin
      .from("registrations")
      .select("*")
      .eq("id", options.registrationId)
      .single<RegistrationRow>(),
    admin.from("event_settings").select("*").eq("id", 1).single(),
  ]);

  if (regErr || !reg) {
    throw new Error("REGISTRATION_NOT_FOUND");
  }

  let photoBuffer: Buffer | null = null;
  if (reg.photo_path) {
    const { data: photoBlob, error: photoErr } = await admin.storage
      .from("photos")
      .download(reg.photo_path);

    if (!photoErr && photoBlob) {
      photoBuffer = Buffer.from(await photoBlob.arrayBuffer());
    }
  }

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
