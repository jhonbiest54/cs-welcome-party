import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { detectImageMagicBytes } from "@/lib/validation/upload";
import {
  buildStatusPayload,
  findRegistrationByRegIdAndPhone,
  GENERIC_STATUS_ERROR,
} from "@/lib/status/lookup";

const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

export async function POST(request: NextRequest) {
  try {
    const ipRaw = request.headers.get("x-forwarded-for");
    const ipHash = hashClientIp(ipRaw);

    const rl = await enforceRateLimit("uploadUrl", ipHash);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many uploads. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Invalid multipart form upload." },
        { status: 400 }
      );
    }

    const regId = String(formData.get("regId") ?? "");
    const phone = String(formData.get("phone") ?? "");
    const turnstileToken = String(formData.get("turnstileToken") ?? "");

    const turnstile = await verifyTurnstileToken(turnstileToken, ipRaw);
    if (!turnstile.ok) {
      return NextResponse.json(
        { error: turnstile.error ?? "Security verification failed." },
        { status: 400 }
      );
    }

    const reg = await findRegistrationByRegIdAndPhone(regId, phone);
    if (!reg) {
      return NextResponse.json({ error: GENERIC_STATUS_ERROR }, { status: 404 });
    }

    if (reg.photo_path && reg.status !== "resubmit") {
      return NextResponse.json(
        { error: "A portrait photo is already on file for this registration." },
        { status: 409 }
      );
    }

    if (reg.status === "rejected" || reg.status === "approved") {
      return NextResponse.json(
        { error: "Portrait photos cannot be changed for finalized passes." },
        { status: 409 }
      );
    }

    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { error: "Please select a portrait photo to upload." },
        { status: 400 }
      );
    }

    if (file.size > MAX_PHOTO_BYTES) {
      return NextResponse.json(
        { error: "Portrait photo exceeds the 3 MB limit." },
        { status: 400 }
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const validated = detectImageMagicBytes(bytes);
    if (!validated) {
      return NextResponse.json(
        { error: "Only valid JPG, PNG, or WebP images are allowed." },
        { status: 400 }
      );
    }

    const folder = reg.pay_method === "cash" ? "cash" : "online";
    const objectPath = `${folder}/${crypto.randomUUID()}.${validated.ext}`;
    const admin = createSupabaseAdminClient();

    const { error: uploadError } = await admin.storage
      .from("photos")
      .upload(objectPath, bytes, {
        contentType: validated.mime,
        upsert: false,
      });

    if (uploadError) {
      return NextResponse.json(
        { error: "Failed to store portrait photo. Please try again." },
        { status: 500 }
      );
    }

    const { data: updated, error: updateError } = await admin
      .from("registrations")
      .update({ photo_path: objectPath })
      .eq("id", reg.id)
      .select("*")
      .single();

    if (updateError || !updated) {
      return NextResponse.json(
        { error: "Could not link portrait photo. Please try again." },
        { status: 500 }
      );
    }

    const payload = await buildStatusPayload(updated);
    return NextResponse.json({ ok: true, registration: payload });
  } catch {
    return NextResponse.json(
      { error: "Unable to upload portrait photo right now." },
      { status: 500 }
    );
  }
}
