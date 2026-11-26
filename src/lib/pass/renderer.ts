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
  dateLine: string;
  venueLine: string;
  passHash: string;
  photoBuffer: Buffer | null;
}): Promise<Buffer> {
  ensureFontsRegistered();

  const W = 800;
  const H = 1200;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // Warm Studio White background
  ctx.fillStyle = "#faf8f5";
  ctx.fillRect(0, 0, W, H);

  // Subtle orange dot grid
  ctx.fillStyle = "rgba(234, 88, 12, 0.08)";
  for (let y = 32; y < H; y += 28) {
    for (let x = 32; x < W; x += 28) {
      ctx.beginPath();
      ctx.arc(x, y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Outer white card with orange frame
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#ea580c";
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 32, 32, W - 64, H - 64, 40);
  ctx.fill();
  ctx.stroke();

  // Top Orange Gradient Header Band
  const hdr = ctx.createLinearGradient(32, 32, W - 32, 272);
  hdr.addColorStop(0, "#ea580c");
  hdr.addColorStop(1, "#f59e0b");
  ctx.save();
  drawRoundedRect(ctx, 32, 32, W - 64, 240, 40);
  ctx.clip();
  ctx.fillStyle = hdr;
  ctx.fillRect(32, 32, W - 64, 240);
  ctx.restore();

  // Lanyard slot pill
  ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
  drawRoundedRect(ctx, W / 2 - 64, 58, 128, 16, 8);
  ctx.fill();

  // Department pill
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  drawRoundedRect(ctx, W / 2 - 220, 96, 440, 36, 18);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = 'bold 16px "JetBrains Mono", monospace';
  ctx.fillText(params.departmentName.toUpperCase(), W / 2, 120);

  // Event Title
  ctx.fillStyle = "#ffffff";
  ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.eventTitle, W / 2, 182);

  // Circular portrait overlapping banner
  const cx = W / 2;
  const cy = 285;
  const radius = 84;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#f1f5f9";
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
      ctx.fillStyle = "#ea580c";
      ctx.font = 'bold 42px "JetBrains Mono", monospace';
      ctx.fillText(params.fullName.slice(0, 2).toUpperCase(), cx, cy + 14);
    }
  }
  ctx.restore();

  // White + Orange portrait ring
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Verified emerald check badge
  ctx.fillStyle = "#10b981";
  ctx.beginPath();
  ctx.arc(cx + 58, cy + 58, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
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
  ctx.fillStyle = "#0f172a";
  ctx.font = '800 34px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.fullName.toUpperCase(), W / 2, 422);

  // Monospace Reg ID + Program pill
  ctx.fillStyle = "#fff7ed";
  ctx.strokeStyle = "#fed7aa";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 110, 446, W - 220, 44, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#9a3412";
  ctx.font = 'bold 19px "JetBrains Mono", monospace';
  ctx.fillText(
    `${params.regId} · ${params.program.toUpperCase()} - Sem ${params.semester} (${params.section})`,
    W / 2,
    475
  );

  // Event Date, Time & Venue Box
  ctx.fillStyle = "#faf8f5";
  ctx.strokeStyle = "#e7dfd4";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 96, 514, W - 192, 92, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = 'bold 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.dateLine, W / 2, 552);
  ctx.fillStyle = "#475569";
  ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(params.venueLine, W / 2, 586);

  // Zoomed-out QR Container encoding ONLY 64-hex pass_hash
  const qrBuffer = await QRCode.toBuffer(params.passHash, {
    errorCorrectionLevel: "H",
    margin: 3,
    width: 240,
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });
  const qrImg = await loadImage(qrBuffer);

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#e7dfd4";
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, W / 2 - 155, 636, 310, 326, 28);
  ctx.fill();
  ctx.stroke();

  ctx.drawImage(qrImg, W / 2 - 118, 662, 236, 236);

  ctx.fillStyle = "#c2410c";
  ctx.font = 'bold 17px "JetBrains Mono", monospace';
  ctx.fillText("SCAN AT GATE", W / 2, 932);

  // Perforated ticket-stub divider
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = "#dfd7cb";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 1004);
  ctx.lineTo(W - 56, 1004);
  ctx.stroke();
  ctx.setLineDash([]);

  // Clean Footer Pill
  ctx.fillStyle = "#0f172a";
  drawRoundedRect(ctx, 110, 1042, W - 220, 56, 16);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = 'bold 19px "JetBrains Mono", monospace';
  ctx.fillText("VALID FOR SINGLE ENTRY · DO NOT SHARE", W / 2, 1077);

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
