import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { detectImageMagicBytes } from "@/lib/validation/upload";
import { stripTrxHash } from "@/lib/validation/registration";
import {
  buildStatusPayload,
  findRegistrationByRegIdAndPhone,
  GENERIC_STATUS_ERROR,
} from "@/lib/status/lookup";

const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

export async function POST(request: NextRequest) {
  try {
    const ipRaw = request.headers.get("x-forwarded-for");
    const ipHash = hashClientIp(ipRaw);

    const rl = await enforceRateLimit("status", ipHash);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many requests. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Invalid resubmit request." },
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

    if (reg.status !== "resubmit") {
      return NextResponse.json(
        { error: "Resubmission is only available when requested by admin." },
        { status: 409 }
      );
    }

    const admin = createSupabaseAdminClient();
    let nextPhotoPath = reg.photo_path;
    let nextReceiptPath = reg.receipt_path;

    const photoFile = formData.get("photo");
    if (photoFile instanceof File && photoFile.size > 0) {
      if (photoFile.size > MAX_PHOTO_BYTES) {
        return NextResponse.json(
          { error: "Portrait photo exceeds the 3 MB limit." },
          { status: 400 }
        );
      }
      const bytes = new Uint8Array(await photoFile.arrayBuffer());
      const validated = detectImageMagicBytes(bytes);
      if (!validated) {
        return NextResponse.json(
          { error: "Portrait photo must be a valid JPG, PNG, or WebP image." },
          { status: 400 }
        );
      }
      const folder = reg.pay_method === "cash" ? "cash" : "online";
      const path = `${folder}/${crypto.randomUUID()}.${validated.ext}`;
      const { error: uploadErr } = await admin.storage
        .from("photos")
        .upload(path, bytes, { contentType: validated.mime, upsert: false });
      if (uploadErr) {
        return NextResponse.json(
          { error: "Failed to upload updated portrait photo." },
          { status: 500 }
        );
      }
      nextPhotoPath = path;
    }

    let nextTrxId = reg.trx_id;
    let nextPayerName = reg.payer_name;
    let nextPayerRef = reg.payer_ref;

    if (reg.pay_method !== "cash") {
      const rawTrx = String(formData.get("trxId") ?? reg.trx_id ?? "");
      const cleanTrx = stripTrxHash(rawTrx);
      if (reg.pay_method === "easypaisa") {
        if (!/^\d{11}$/.test(cleanTrx)) {
          return NextResponse.json(
            {
              error:
                "Easypaisa TRX ID must be exactly 11 digits (e.g. 12345678901).",
            },
            { status: 400 }
          );
        }
      } else if (reg.pay_method === "jazzcash") {
        if (!/^[A-Za-z0-9\-_/]{8,30}$/.test(cleanTrx)) {
          return NextResponse.json(
            { error: "JazzCash Transaction ID (TID) must be 8–30 characters." },
            { status: 400 }
          );
        }
      } else if (!/^[A-Za-z0-9\-_/]{6,30}$/.test(cleanTrx)) {
        return NextResponse.json(
          { error: "Bank reference ID must be 6–30 alphanumeric characters." },
          { status: 400 }
        );
      }

      const payerName = String(
        formData.get("payerName") ?? reg.payer_name ?? ""
      ).trim();
      const payerRef = String(
        formData.get("payerRef") ?? reg.payer_ref ?? ""
      ).trim();

      if (payerName.length < 2 || payerName.length > 80) {
        return NextResponse.json(
          { error: "Sender account name must be 2–80 characters." },
          { status: 400 }
        );
      }
      if (!/^\d{4}$/.test(payerRef)) {
        return NextResponse.json(
          { error: "Enter the last 4 digits of the sender account/number." },
          { status: 400 }
        );
      }

      const { data: dupTrx } = await admin
        .from("registrations")
        .select("id")
        .eq("trx_id", cleanTrx)
        .neq("status", "rejected")
        .neq("id", reg.id)
        .maybeSingle();

      if (dupTrx) {
        return NextResponse.json(
          {
            error:
              "This Transaction ID is already linked to another active registration.",
          },
          { status: 409 }
        );
      }

      const receiptFile = formData.get("receipt");
      if (receiptFile instanceof File && receiptFile.size > 0) {
        if (receiptFile.size > MAX_RECEIPT_BYTES) {
          return NextResponse.json(
            { error: "Receipt screenshot exceeds the 5 MB limit." },
            { status: 400 }
          );
        }
        const bytes = new Uint8Array(await receiptFile.arrayBuffer());
        const validated = detectImageMagicBytes(bytes);
        if (!validated) {
          return NextResponse.json(
            { error: "Receipt must be a valid JPG, PNG, or WebP image." },
            { status: 400 }
          );
        }
        const path = `online/${crypto.randomUUID()}.${validated.ext}`;
        const { error: uploadErr } = await admin.storage
          .from("receipts")
          .upload(path, bytes, { contentType: validated.mime, upsert: false });
        if (uploadErr) {
          return NextResponse.json(
            { error: "Failed to upload updated receipt screenshot." },
            { status: 500 }
          );
        }
        nextReceiptPath = path;
      }

      nextTrxId = cleanTrx;
      nextPayerName = payerName;
      nextPayerRef = payerRef;
    }

    const { data: updated, error: updateError } = await admin
      .from("registrations")
      .update({
        photo_path: nextPhotoPath,
        receipt_path: nextReceiptPath,
        trx_id: nextTrxId,
        payer_name: nextPayerName,
        payer_ref: nextPayerRef,
        status: "pending",
        reject_reason: null,
        verified_by: null,
        verified_at: null,
      })
      .eq("id", reg.id)
      .select("*")
      .single();

    if (updateError || !updated) {
      return NextResponse.json(
        { error: "Could not save resubmission. Please try again." },
        { status: 500 }
      );
    }

    const payload = await buildStatusPayload(updated);
    return NextResponse.json({ ok: true, registration: payload });
  } catch {
    return NextResponse.json(
      { error: "Unable to process resubmission right now." },
      { status: 500 }
    );
  }
}
