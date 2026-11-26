import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { normalizePakPhone } from "@/lib/validation/upload";
import {
  normalizeStudentName,
  registerPayloadSchema,
  stripTrxHash,
} from "@/lib/validation/registration";

async function storageObjectExists(
  bucket: "photos" | "receipts",
  path: string
): Promise<boolean> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.storage
    .from(bucket)
    .createSignedUrl(path, 30);
  return !error && Boolean(data?.signedUrl);
}

function generateCandidateRegId(prefix: string, fiveDigits = false): string {
  const num = fiveDigits
    ? crypto.randomInt(10000, 100000)
    : crypto.randomInt(1000, 10000);
  return `${prefix}-${num}`;
}

export async function POST(request: NextRequest) {
  try {
    const rawIp = request.headers.get("x-forwarded-for");
    const ipHash = hashClientIp(rawIp);

    const rl = await enforceRateLimit("register", ipHash);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error:
            "Too many registration attempts from your network. Please wait 15 minutes.",
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = registerPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid registration details." },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const turnstile = await verifyTurnstileToken(data.turnstileToken, rawIp);
    if (!turnstile.ok) {
      return NextResponse.json({ error: turnstile.error }, { status: 400 });
    }

    const normalizedPhone = normalizePakPhone(data.phone);
    if (!normalizedPhone) {
      return NextResponse.json(
        { error: "Invalid Pakistani mobile number." },
        { status: 400 }
      );
    }

    const cleanTrx = stripTrxHash(data.trxId);
    const normalizedName = normalizeStudentName(data.fullName);

    const admin = createSupabaseAdminClient();

    // 1. Load live event settings & enforce fee/open/deadline/capacity
    const { data: settings, error: settingsErr } = await admin
      .from("event_settings")
      .select(
        "fee_amount, registration_open, registration_deadline, max_seats, id_prefix"
      )
      .eq("id", 1)
      .maybeSingle();

    if (settingsErr || !settings) {
      return NextResponse.json(
        { error: "Event configuration unavailable." },
        { status: 500 }
      );
    }

    if (!settings.registration_open) {
      return NextResponse.json(
        { error: "Online registration is currently closed." },
        { status: 403 }
      );
    }

    if (
      settings.registration_deadline &&
      new Date(settings.registration_deadline).getTime() < Date.now()
    ) {
      return NextResponse.json(
        { error: "The registration deadline has passed." },
        { status: 403 }
      );
    }

    if (settings.max_seats !== null) {
      const { count } = await admin
        .from("registrations")
        .select("id", { count: "exact", head: true })
        .neq("status", "rejected");
      if ((count ?? 0) >= settings.max_seats) {
        return NextResponse.json(
          { error: "Maximum event seat capacity has been reached." },
          { status: 403 }
        );
      }
    }

    // Fee mismatch protection (409 Conflict)
    if (data.expectedFee !== settings.fee_amount) {
      return NextResponse.json(
        {
          error: `Event fee was updated to ${settings.fee_amount} PKR. Please review the updated fee and resubmit.`,
          currentFee: settings.fee_amount,
        },
        { status: 409 }
      );
    }

    // 2. Verify active payment account matches selected method
    const { data: account } = await admin
      .from("payment_accounts")
      .select("id, method, active")
      .eq("id", data.paidToAccountId)
      .eq("method", data.payMethod)
      .eq("active", true)
      .maybeSingle();

    if (!account) {
      return NextResponse.json(
        { error: "Selected payment account is no longer active. Please refresh." },
        { status: 400 }
      );
    }

    // 3. Verify uploaded photo & receipt actually exist in private buckets
    const [photoExists, receiptExists] = await Promise.all([
      storageObjectExists("photos", data.photoPath),
      storageObjectExists("receipts", data.receiptPath),
    ]);

    if (!photoExists || !receiptExists) {
      return NextResponse.json(
        { error: "Uploaded portrait or receipt was not found. Please re-upload." },
        { status: 400 }
      );
    }

    // 4. Duplicate guards (active phone + non-rejected TRX)
    const { data: existingPhone } = await admin
      .from("registrations")
      .select("id")
      .eq("phone", normalizedPhone)
      .in("status", ["pending", "approved", "resubmit"])
      .maybeSingle();

    if (existingPhone) {
      return NextResponse.json(
        {
          error:
            "This mobile number already has an active registration. Check your status on /status.",
        },
        { status: 409 }
      );
    }

    const { data: existingTrx } = await admin
      .from("registrations")
      .select("id")
      .eq("pay_method", data.payMethod)
      .ilike("trx_id", cleanTrx)
      .neq("status", "rejected")
      .maybeSingle();

    if (existingTrx) {
      return NextResponse.json(
        {
          error:
            "This Transaction / Reference ID has already been submitted for another registration.",
        },
        { status: 409 }
      );
    }

    // 5. Cross-payment duplicate_warning check (same normalized_name + program + semester + section)
    const { data: dupMatches } = await admin
      .from("registrations")
      .select("id")
      .eq("normalized_name", normalizedName)
      .eq("program", data.program)
      .eq("semester", data.semester)
      .eq("section", data.section)
      .neq("status", "rejected");

    const hasDupWarning = Boolean(dupMatches && dupMatches.length > 0);

    // 6. Insert with collision-safe random AWKUM-CS-2026-xxxx ID
    let createdRegId: string | null = null;
    let createdAt = new Date().toISOString();

    for (let attempt = 0; attempt < 10; attempt++) {
      const candidateId = generateCandidateRegId(
        settings.id_prefix || "AWKUM-CS-2026",
        attempt >= 7
      );

      const { data: inserted, error: insertErr } = await admin
        .from("registrations")
        .insert({
          reg_id: candidateId,
          full_name: data.fullName.trim().replace(/\s+/g, " "),
          normalized_name: normalizedName,
          phone: normalizedPhone,
          program: data.program,
          semester: data.semester,
          section: data.section,
          email: data.email ? data.email.toLowerCase() : null,
          photo_path: data.photoPath,
          pay_method: data.payMethod,
          paid_to_account_id: account.id,
          trx_id: cleanTrx,
          amount: settings.fee_amount,
          payer_name: data.payerName.trim(),
          payer_ref: data.payerRef,
          receipt_path: data.receiptPath,
          agreed_terms: true,
          duplicate_warning: hasDupWarning,
          ip_hash: ipHash,
          status: "pending",
        })
        .select("reg_id, created_at")
        .single();

      if (!insertErr && inserted) {
        createdRegId = inserted.reg_id;
        createdAt = inserted.created_at;
        break;
      }

      // Unique violation could be reg_id collision OR concurrent phone/trx race
      if (insertErr?.code === "23505") {
        const msg = insertErr.message.toLowerCase();
        if (msg.includes("uq_reg_active_phone")) {
          return NextResponse.json(
            { error: "This mobile number already has an active registration." },
            { status: 409 }
          );
        }
        if (msg.includes("uq_reg_trx")) {
          return NextResponse.json(
            { error: "This Transaction ID has already been submitted." },
            { status: 409 }
          );
        }
        // Otherwise reg_id collided — retry with another random ID
        continue;
      }

      return NextResponse.json(
        { error: "Unable to complete registration. Please try again." },
        { status: 500 }
      );
    }

    if (!createdRegId) {
      return NextResponse.json(
        { error: "Could not allocate a unique Registration ID. Please retry." },
        { status: 500 }
      );
    }

    if (hasDupWarning && dupMatches && dupMatches.length > 0) {
      await admin
        .from("registrations")
        .update({ duplicate_warning: true })
        .in(
          "id",
          dupMatches.map((m) => m.id)
        );
    }

    return NextResponse.json({
      ok: true,
      regId: createdRegId,
      fullName: data.fullName.trim().replace(/\s+/g, " "),
      program: data.program,
      semester: data.semester,
      section: data.section,
      amount: settings.fee_amount,
      payMethod: data.payMethod,
      createdAt,
    });
  } catch {
    return NextResponse.json(
      { error: "Unexpected error processing registration." },
      { status: 500 }
    );
  }
}
