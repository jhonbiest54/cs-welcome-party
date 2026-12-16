import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import {
  normalizeStudentName,
  stripTrxHash,
} from "@/lib/validation/registration";
import { recordInstantPaymentConfirmation } from "@/lib/notifications/payment-reminders";
import { getOnlinePaymentConfig } from "@/lib/settings/payment-config";

const crOwnFeeSchema = z
  .object({
    payMethod: z.enum(["easypaisa", "jazzcash", "bank"]),
    paidToAccountId: z.string().uuid("Select a valid receiving account"),
    trxId: z.string().trim().min(6, "Transaction ID is required").max(40),
    payerName: z.string().trim().min(2, "Sender account name is required").max(80),
    payerRef: z.string().trim().regex(/^\d{4}$/, "Enter sender last 4 digits"),
    receiptPath: z
      .string()
      .trim()
      .min(10, "Payment receipt screenshot is required")
      .refine((p) => p.startsWith("online/"), {
        message: "Invalid receipt reference",
      }),
  })
  .superRefine((val, ctx) => {
    const clean = stripTrxHash(val.trxId);
    if (val.payMethod === "easypaisa" && !/^\d{11}$/.test(clean)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["trxId"],
        message: "Easypaisa TRX ID must be exactly 11 digits",
      });
    } else if (
      val.payMethod === "jazzcash" &&
      !/^[A-Za-z0-9\-_/]{8,30}$/.test(clean)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["trxId"],
        message: "JazzCash Transaction ID (TID) must be 8–30 characters",
      });
    } else if (
      val.payMethod === "bank" &&
      !/^[A-Za-z0-9\-_/]{6,30}$/.test(clean)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["trxId"],
        message: "Bank reference ID must be 6–30 alphanumeric characters",
      });
    }
  });

function generateRegId(prefix: string, fiveDigits = false): string {
  const num = fiveDigits
    ? crypto.randomInt(10000, 100000)
    : crypto.randomInt(1000, 10000);
  return `${prefix}-${num}`;
}

export async function POST(request: NextRequest) {
  try {
    const session = await checkStaffSession({
      allowedRoles: ["cr", "gr"],
      requireAdminAal2: false,
      allowCrWaitlistStatus: true,
    });

    if (!session.ok) {
      return NextResponse.json(
        { error: "Unauthorized." },
        { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
      );
    }

    const { profile, userId } = session;
    if (profile.onboarding_status !== "fee_required") {
      return NextResponse.json(
        { error: "Your account is not currently awaiting own-fee submission." },
        { status: 400 }
      );
    }

    if (
      !profile.phone ||
      !profile.photo_path ||
      !profile.assigned_program ||
      !profile.assigned_semester ||
      !profile.assigned_section
    ) {
      return NextResponse.json(
        { error: "Applicant profile details are incomplete. Contact admin." },
        { status: 400 }
      );
    }

    const rl = await enforceRateLimit("register", `cr-fee:${userId}`);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many fee submission attempts. Please wait." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = crOwnFeeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payment details." },
        { status: 400 }
      );
    }

    const admin = createSupabaseAdminClient();
    const [{ data: settings }, { data: account }, paymentConfig] = await Promise.all([
      admin
        .from("event_settings")
        .select("fee_amount, id_prefix")
        .eq("id", 1)
        .maybeSingle(),
      admin
        .from("payment_accounts")
        .select("id, method, active")
        .eq("id", parsed.data.paidToAccountId)
        .eq("active", true)
        .maybeSingle(),
      getOnlinePaymentConfig(),
    ]);

    const accountValid =
      Boolean(account) &&
      (account!.method === parsed.data.payMethod ||
        (parsed.data.payMethod === "jazzcash" &&
          paymentConfig.jazzcashEnabled &&
          account!.method === "easypaisa"));

    if (!settings || !account || !accountValid) {
      return NextResponse.json(
        { error: "Invalid payment account or event configuration." },
        { status: 400 }
      );
    }

    const { data: receiptSigned, error: receiptErr } = await admin.storage
      .from("receipts")
      .createSignedUrl(parsed.data.receiptPath, 30);

    if (receiptErr || !receiptSigned?.signedUrl) {
      return NextResponse.json(
        { error: "Receipt screenshot could not be verified. Please re-upload." },
        { status: 400 }
      );
    }

    const cleanTrx = stripTrxHash(parsed.data.trxId);
    const { data: existingTrx } = await admin
      .from("registrations")
      .select("id")
      .ilike("trx_id", cleanTrx)
      .neq("status", "rejected")
      .maybeSingle();

    if (existingTrx) {
      return NextResponse.json(
        { error: "This Transaction ID has already been submitted." },
        { status: 409 }
      );
    }

    const { data: existingPhone } = await admin
      .from("registrations")
      .select("id")
      .eq("phone", profile.phone)
      .in("status", ["pending", "approved", "resubmit"])
      .maybeSingle();

    if (existingPhone) {
      return NextResponse.json(
        {
          error:
            "A registration with your mobile number already exists. Contact admin to link it to your CR account.",
        },
        { status: 409 }
      );
    }

    const ipHash = hashClientIp(request.headers.get("x-forwarded-for"));
    let created: { id: string; reg_id: string; created_at: string } | null = null;
    let dbPayMethod: "easypaisa" | "jazzcash" | "bank" = parsed.data.payMethod;

    for (let attempt = 0; attempt < 10; attempt++) {
      const candidateId = generateRegId(
        settings.id_prefix || "AWKUM-CS-2026",
        attempt >= 7
      );

      let { data: inserted, error: insErr } = await admin
        .from("registrations")
        .insert({
          reg_id: candidateId,
          full_name: profile.full_name,
          normalized_name: normalizeStudentName(profile.full_name),
          phone: profile.phone,
          email: profile.email,
          program: profile.assigned_program,
          semester: profile.assigned_semester,
          section: profile.assigned_section,
          photo_path: profile.photo_path,
          pay_method: dbPayMethod,
          paid_to_account_id: account.id,
          trx_id: cleanTrx,
          amount: settings.fee_amount,
          payer_name: parsed.data.payerName.trim(),
          payer_ref: parsed.data.payerRef,
          receipt_path: parsed.data.receiptPath,
          agreed_terms: true,
          ip_hash: ipHash,
          status: "pending",
        })
        .select("id, reg_id, created_at")
        .single();

      if (
        insErr &&
        dbPayMethod === "jazzcash" &&
        (insErr.code === "22P02" ||
          insErr.code === "23514" ||
          /pay_method|check|enum/i.test(insErr.message ?? ""))
      ) {
        dbPayMethod = "easypaisa";
        const retry = await admin
          .from("registrations")
          .insert({
            reg_id: candidateId,
            full_name: profile.full_name,
            normalized_name: normalizeStudentName(profile.full_name),
            phone: profile.phone,
            email: profile.email,
            program: profile.assigned_program,
            semester: profile.assigned_semester,
            section: profile.assigned_section,
            photo_path: profile.photo_path,
            pay_method: "easypaisa",
            paid_to_account_id: account.id,
            trx_id: cleanTrx,
            amount: settings.fee_amount,
            payer_name: parsed.data.payerName.trim(),
            payer_ref: parsed.data.payerRef,
            receipt_path: parsed.data.receiptPath,
            agreed_terms: true,
            ip_hash: ipHash,
            status: "pending",
          })
          .select("id, reg_id, created_at")
          .single();
        inserted = retry.data;
        insErr = retry.error;
      }

      if (!insErr && inserted) {
        created = inserted;
        break;
      }

      if (insErr?.code === "23505") {
        continue;
      }

      return NextResponse.json(
        { error: "Unable to record your party fee payment. Please try again." },
        { status: 500 }
      );
    }

    if (!created) {
      return NextResponse.json(
        { error: "Could not allocate Registration ID. Please retry." },
        { status: 500 }
      );
    }

    await Promise.all([
      admin
        .from("staff_profiles")
        .update({
          own_registration_id: created.id,
          onboarding_status: "fee_submitted",
        })
        .eq("user_id", userId),
      recordInstantPaymentConfirmation({
        staffUserId: userId,
        targetId: created.id,
        submissionType: "own_fee",
        amount: settings.fee_amount,
        method: parsed.data.payMethod,
        submittedAt: created.created_at,
        regId: created.reg_id,
        isOwnFee: true,
      }),
    ]);

    return NextResponse.json({
      ok: true,
      regId: created.reg_id,
    });
  } catch {
    return NextResponse.json(
      { error: "Unexpected error submitting CR/GR fee." },
      { status: 500 }
    );
  }
}
