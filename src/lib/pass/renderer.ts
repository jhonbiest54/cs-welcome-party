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

export async function renderPassCardPng(params: {
  regId: string;
  fullName: string;
  program: string;
  semester: number;
  section: string;
  departmentName: string;
  eventTitle: string;
  venueSubtitle: string;
  passHash: string;
  photoBuffer: Buffer | null;
}): Promise<Buffer> {
  ensureFontsRegistered();

  const W = 800;
  const H = 1200;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // Deep navy gradient
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#0a0f1c");
  bg.addColorStop(0.5, "#0b1220");
  bg.addColorStop(1, "#070b14");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle dotted grid
  ctx.fillStyle = "rgba(148, 163, 184, 0.08)";
  for (let y = 32; y < H; y += 26) {
    for (let x = 32; x < W; x += 26) {
      ctx.beginPath();
      ctx.arc(x, y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Subtle emerald + orange ambient glow at top
  const glow = ctx.createRadialGradient(W / 2, 160, 20, W / 2, 160, 420);
  glow.addColorStop(0, "rgba(16, 185, 129, 0.16)");
  glow.addColorStop(1, "rgba(16, 185, 129, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 560);

  // Outer emerald frame
  ctx.strokeStyle = "rgba(16, 185, 129, 0.72)";
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 36);
  ctx.stroke();

  // Top lanyard slot pill
  ctx.fillStyle = "#050810";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, W / 2 - 72, 54, 144, 22, 11);
  ctx.fill();
  ctx.stroke();

  // Department pill
  ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
  ctx.strokeStyle = "rgba(16, 185, 129, 0.55)";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, W / 2 - 230, 102, 460, 40, 20);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#6ee7b7";
  ctx.font = 'bold 17px "JetBrains Mono", monospace';
  ctx.fillText(params.departmentName.toUpperCase(), W / 2, 128);

  // Event Title & Subtitle
  ctx.fillStyle = "#ffffff";
  ctx.font = '800 38px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.eventTitle.toUpperCase(), W / 2, 194);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.venueSubtitle, W / 2, 232);

  // Circular portrait
  const cx = W / 2;
  const cy = 352;
  const radius = 84;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#1e293b";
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
      ctx.fillStyle = "#6ee7b7";
      ctx.font = 'bold 42px "JetBrains Mono", monospace';
      ctx.fillText(params.fullName.slice(0, 2).toUpperCase(), cx, cy + 14);
    }
  }
  ctx.restore();

  // Emerald ring
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Verified check badge
  ctx.fillStyle = "#10b981";
  ctx.beginPath();
  ctx.arc(cx + 58, cy + 58, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#0b1220";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(cx + 50, cy + 58);
  ctx.lineTo(cx + 56, cy + 64);
  ctx.lineTo(cx + 67, cy + 51);
  ctx.stroke();

  // Uppercase Student Name
  ctx.fillStyle = "#ffffff";
  ctx.font = '800 34px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.fullName.toUpperCase(), W / 2, 488);

  // Monospace Reg ID + Program pill
  ctx.fillStyle = "#0f172a";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 110, 514, W - 220, 44, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#e2e8f0";
  ctx.font = 'bold 19px "JetBrains Mono", monospace';
  ctx.fillText(
    `${params.regId} · ${params.program.toUpperCase()} - Semester ${params.semester} (${params.section})`,
    W / 2,
    543
  );

  // White QR Container encoding ONLY 64-hex pass_hash
  const qrBuffer = await QRCode.toBuffer(params.passHash, {
    errorCorrectionLevel: "H",
    margin: 1,
    width: 280,
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });
  const qrImg = await loadImage(qrBuffer);

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, W / 2 - 170, 588, 340, 368, 28);
  ctx.fill();
  ctx.stroke();

  ctx.drawImage(qrImg, W / 2 - 140, 614, 280, 280);

  ctx.fillStyle = "#0f172a";
  ctx.font = 'bold 17px "JetBrains Mono", monospace';
  ctx.fillText("HMAC-SHA256 VERIFIED", W / 2, 932);

  // Perforated ticket-stub divider
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(48, 995);
  ctx.lineTo(W - 48, 995);
  ctx.stroke();
  ctx.setLineDash([]);

  // Side notches
  ctx.fillStyle = "#070b14";
  ctx.beginPath();
  ctx.arc(24, 995, 16, -Math.PI / 2, Math.PI / 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(W - 24, 995, 16, Math.PI / 2, -Math.PI / 2);
  ctx.fill();

  // Red warning pill
  ctx.fillStyle = "rgba(136, 19, 55, 0.65)";
  ctx.strokeStyle = "rgba(244, 63, 94, 0.55)";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 90, 1026, W - 180, 44, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fecdd3";
  ctx.font = 'bold 17px "JetBrains Mono", monospace';
  ctx.fillText(
    "SINGLE-ENTRY CRYPTOGRAPHIC PASS — DO NOT SHARE",
    W / 2,
    1054
  );

  // Footer signature
  const upperHash = params.passHash.toUpperCase();
  const sig = `${upperHash.slice(0, 10)}...${upperHash.slice(-8)}`;
  ctx.fillStyle = "#94a3b8";
  ctx.font = 'bold 18px "JetBrains Mono", monospace';
  ctx.fillText(`PAYMENT CONFIRMED · SIG: ${sig}`, W / 2, 1122);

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

  if (!reg.photo_path) {
    throw new Error("MISSING_PHOTO");
  }

  const { data: photoBlob, error: photoErr } = await admin.storage
    .from("photos")
    .download(reg.photo_path);

  const photoBuffer =
    !photoErr && photoBlob
      ? Buffer.from(await photoBlob.arrayBuffer())
      : null;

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
  const venueParts: string[] = [];
  if (settings?.venue) venueParts.push(settings.venue);
  if (settings?.event_date) venueParts.push(settings.event_date);
  if (settings?.doors_open_time)
    venueParts.push(`Doors Open ${settings.doors_open_time}`);
  const venueSubtitle =
    venueParts.length > 0
      ? venueParts.join(" · ")
      : "Venue & date to be announced";

  const pngBuffer = await renderPassCardPng({
    regId: reg.reg_id,
    fullName: reg.full_name,
    program: reg.program,
    semester: reg.semester,
    section: reg.section,
    departmentName:
      settings?.department_name ?? "Department of Computer Science",
    eventTitle: settings?.event_title ?? "Welcome & Farewell Pass",
    venueSubtitle,
    passHash,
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

  const nowIso = new Date().toISOString();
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
