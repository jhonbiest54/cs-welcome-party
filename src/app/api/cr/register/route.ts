import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import { normalizePakPhone } from "@/lib/validation/upload";
import {
  normalizeStudentName,
  stripTrxHash,
} from "@/lib/validation/registration";
import { getCrStats } from "@/lib/cr/stats";
import { recordInstantPaymentConfirmation } from "@/lib/notifications/payment-reminders";

function normalizeCnic(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 13) return null;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

const crIntakeSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(3, "Student full name must be at least 3 characters")
      .max(80, "Full name must be 80 characters or fewer"),
    phone: z
      .string()
      .trim()
      .refine((v) => normalizePakPhone(v) !== null, {
        message: "Enter a valid Pakistani mobile number (e.g. 03001234567)",
      }),
    cnic: z
      .string()
      .trim()
      .refine((v) => normalizeCnic(v) !== null, {
        message: "Enter a valid 13-digit CNIC (e.g. 16101-1234567-1)",
      }),
    email: z
      .string()
      .trim()
      .email("Enter a valid email address")
      .max(160)
      .optional()
      .or(z.literal("")),
    payMethod: z.enum(["cash", "easypaisa", "jazzcash", "bank"]).default("cash"),
    paidToAccountId: z.string().uuid().optional().nullable(),
    trxId: z.string().trim().max(40).optional().nullable(),
    payerName: z.string().trim().max(80).optional().nullable(),
    payerRef: z.string().trim().max(4).optional().nullable(),
    receiptPath: z
      .string()
      .trim()
      .optional()
      .nullable()
      .refine(
        (p) => !p || /^online\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/i.test(p),
        {
          message: "Invalid receipt reference",
        }
      ),
  })
  .superRefine((val, ctx) => {
    if (val.payMethod !== "cash") {
      if (!val.paidToAccountId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paidToAccountId"],
          message: "Select the payment account",
        });
      }
      const cleanTrx = stripTrxHash(val.trxId ?? "");
      if (val.payMethod === "easypaisa" && !/^\d{11}$/.test(cleanTrx)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["trxId"],
          message: "Easypaisa TRX ID must be 11 digits",
        });
      } else if (
        val.payMethod === "jazzcash" &&
        !/^[A-Za-z0-9\-_/]{8,30}$/.test(cleanTrx)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["trxId"],
          message: "JazzCash Transaction ID (TID) must be 8–30 characters",
        });
      } else if (
        val.payMethod === "bank" &&
        !/^[A-Za-z0-9\-_/]{6,30}$/.test(cleanTrx)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["trxId"],
          message: "Bank reference ID must be 6–30 characters",
        });
      }
      if (!val.payerName || val.payerName.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payerName"],
          message: "Sender account name is required",
        });
      }
      if (!val.payerRef || !/^\d{4}$/.test(val.payerRef.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payerRef"],
          message: "Enter the last 4 digits of sender account/number",
        });
      }
      if (!val.receiptPath) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["receiptPath"],
          message: "Upload the online payment receipt screenshot",
        });
      }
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
    });

    if (!session.ok) {
      const status = session.code === "UNAUTHENTICATED" ? 401 : 403;
      return NextResponse.json(
        { error: "CR/GR authorization failed." },
        { status }
      );
    }

    const { userId, profile } = session;
    if (
      !profile.assigned_program ||
      !profile.assigned_semester ||
      !profile.assigned_section
    ) {
      return NextResponse.json(
        { error: "Your CR/GR profile is missing class/section assignment." },
        { status: 403 }
      );
    }

    const rl = await enforceRateLimit("crRegister", `cr:${userId}`);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error:
            "Hourly submission cap reached (30 entries/hour). Please contact admin if you need a higher limit.",
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = crIntakeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? "Invalid student entry fields.",
        },
        { status: 400 }
      );
    }

    const normalizedPhone = normalizePakPhone(parsed.data.phone);
    const normalizedCnic = normalizeCnic(parsed.data.cnic);
    if (!normalizedPhone || !normalizedCnic) {
      return NextResponse.json(
        { error: "Enter a valid Pakistani mobile number and 13-digit CNIC." },
        { status: 400 }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data: settings, error: settingsErr } = await admin
      .from("event_settings")
      .select(
        "fee_amount, registration_open, cash_submissions_open, registration_deadline, max_seats, id_prefix"
      )
      .eq("id", 1)
      .single();

    if (settingsErr || !settings) {
      return NextResponse.json(
        { error: "Event configuration unavailable." },
        { status: 500 }
      );
    }

    if (!settings.registration_open) {
      return NextResponse.json(
        { error: "New registrations are closed during the event." },
        { status: 403 }
      );
    }

    if (!settings.cash_submissions_open) {
      return NextResponse.json(
        { error: "CR/GR submissions are currently closed by an administrator." },
        { status: 403 }
      );
    }

    if (settings.registration_deadline) {
      const dl = new Date(settings.registration_deadline);
      if (!Number.isNaN(dl.getTime()) && Date.now() > dl.getTime()) {
        return NextResponse.json(
          { error: "The registration deadline has passed." },
          { status: 403 }
        );
      }
    }

    if (settings.max_seats) {
      const { count } = await admin
        .from("registrations")
        .select("id", { count: "exact", head: true })
        .in("status", ["pending", "approved", "resubmit"]);
      if ((count ?? 0) >= settings.max_seats) {
        return NextResponse.json(
          { error: "Maximum event seat capacity has been reached." },
          { status: 403 }
        );
      }
    }

    // Generic error on duplicate active phone so CRs cannot probe phone existence
    const GENERIC_DUP_MSG =
      "Unable to register student — please ask the student to check /status or contact admin";

    const { data: existingPhone } = await admin
      .from("registrations")
      .select("id")
      .eq("phone", normalizedPhone)
      .in("status", ["pending", "approved", "resubmit"])
      .maybeSingle();

    if (existingPhone) {
      return NextResponse.json({ error: GENERIC_DUP_MSG }, { status: 409 });
    }

    let cleanTrxId: string | null = null;
    if (parsed.data.payMethod !== "cash") {
      cleanTrxId = stripTrxHash(parsed.data.trxId ?? "");
      const { data: dupTrx } = await admin
        .from("registrations")
        .select("id")
        .eq("pay_method", parsed.data.payMethod)
        .ilike("trx_id", cleanTrxId)
        .neq("status", "rejected")
        .maybeSingle();

      if (dupTrx) {
        return NextResponse.json(
          {
            error:
              "This Transaction ID is already used on another active registration.",
          },
          { status: 409 }
        );
      }
    }

    const normalizedName = normalizeStudentName(parsed.data.fullName);
    const { data: existingSameClass } = await admin
      .from("registrations")
      .select("id")
      .eq("normalized_name", normalizedName)
      .eq("program", profile.assigned_program)
      .eq("semester", profile.assigned_semester)
      .eq("section", profile.assigned_section)
      .neq("status", "rejected");

    const hasDupWarning = Boolean(
      existingSameClass && existingSameClass.length > 0
    );
    const ipHash = hashClientIp(request.headers.get("x-forwarded-for"));
    const prefix = settings.id_prefix || "AWKUM-CS-2026";

    let createdId: string | null = null;
    let createdRegId: string | null = null;
    let createdAtIso: string | null = null;
    let dbPayMethod = parsed.data.payMethod;
    for (let attempt = 0; attempt < 10; attempt++) {
      const candidateId = generateRegId(prefix, attempt >= 6);
      let { data: inserted, error: insertErr } = await admin
        .from("registrations")
        .insert({
          reg_id: candidateId,
          full_name: parsed.data.fullName.trim().replace(/\s+/g, " "),
          normalized_name: normalizedName,
          phone: normalizedPhone,
          cnic: normalizedCnic,
          email: parsed.data.email?.trim() || null,
          program: profile.assigned_program,
          semester: profile.assigned_semester,
          section: profile.assigned_section,
          photo_path: null,
          pay_method: dbPayMethod,
          paid_to_account_id:
            parsed.data.payMethod === "cash"
              ? null
              : parsed.data.paidToAccountId ?? null,
          collected_by_staff_id: userId,
          trx_id: cleanTrxId,
          payer_name:
            parsed.data.payMethod === "cash"
              ? null
              : parsed.data.payerName?.trim() || null,
          payer_ref:
            parsed.data.payMethod === "cash"
              ? null
              : parsed.data.payerRef?.trim() || null,
          receipt_path:
            parsed.data.payMethod === "cash"
              ? null
              : parsed.data.receiptPath ?? null,
          amount: settings.fee_amount,
          agreed_terms: true,
          duplicate_warning: hasDupWarning,
          ip_hash: ipHash,
          status: "pending",
        })
        .select("id, reg_id, created_at")
        .single();

      if (
        insertErr &&
        dbPayMethod === "jazzcash" &&
        (insertErr.code === "22P02" ||
          insertErr.code === "23514" ||
          /pay_method|check|enum/i.test(insertErr.message ?? ""))
      ) {
        dbPayMethod = "easypaisa";
        const retry = await admin
          .from("registrations")
          .insert({
            reg_id: candidateId,
            full_name: parsed.data.fullName.trim().replace(/\s+/g, " "),
            normalized_name: normalizedName,
            phone: normalizedPhone,
            cnic: normalizedCnic,
            email: parsed.data.email?.trim() || null,
            program: profile.assigned_program,
            semester: profile.assigned_semester,
            section: profile.assigned_section,
            photo_path: null,
            pay_method: "easypaisa",
            paid_to_account_id: parsed.data.paidToAccountId ?? null,
            collected_by_staff_id: userId,
            trx_id: cleanTrxId,
            payer_name: parsed.data.payerName?.trim() || null,
            payer_ref: parsed.data.payerRef?.trim() || null,
            receipt_path: parsed.data.receiptPath ?? null,
            amount: settings.fee_amount,
            agreed_terms: true,
            duplicate_warning: hasDupWarning,
            ip_hash: ipHash,
            status: "pending",
          })
          .select("id, reg_id, created_at")
          .single();
        inserted = retry.data;
        insertErr = retry.error;
      }

      if (!insertErr && inserted) {
        createdId = inserted.id;
        createdRegId = inserted.reg_id;
        createdAtIso = inserted.created_at;
        break;
      }
      if (insertErr && insertErr.code === "23505") {
        const msg = insertErr.message.toLowerCase();
        if (msg.includes("uq_reg_active_phone")) {
          return NextResponse.json({ error: GENERIC_DUP_MSG }, { status: 409 });
        }
        if (msg.includes("uq_reg_trx")) {
          return NextResponse.json(
            {
              error:
                "This Transaction ID is already used on another active registration.",
            },
            { status: 409 }
          );
        }
        continue;
      }
      return NextResponse.json(
        { error: "Could not save student entry. Please try again." },
        { status: 500 }
      );
    }

    if (!createdRegId) {
      return NextResponse.json(
        { error: "Unable to allocate Registration ID. Please try again." },
        { status: 500 }
      );
    }

    if (hasDupWarning && existingSameClass) {
      const ids = existingSameClass.map((r) => r.id);
      await admin
        .from("registrations")
        .update({ duplicate_warning: true })
        .in("id", ids);
    }

    const stats = await getCrStats(userId);
    const cleanStudentName = parsed.data.fullName.trim().replace(/\s+/g, " ");
    await Promise.all([
      admin.from("audit_log").insert({
        staff_id: userId,
        action: "CR_STUDENT_REGISTERED",
        target_id: createdId,
        meta: {
          regId: createdRegId,
          studentName: cleanStudentName,
          crName: profile.full_name,
          amount: settings.fee_amount,
        },
      }),
      createdId
        ? recordInstantPaymentConfirmation({
            staffUserId: userId,
            targetId: createdId,
            submissionType: "cash_entry",
            amount: settings.fee_amount,
            method: parsed.data.payMethod,
            submittedAt: createdAtIso ?? new Date().toISOString(),
            studentName: cleanStudentName,
            regId: createdRegId,
          })
        : Promise.resolve(),
    ]);
    return NextResponse.json(
      {
        ok: true,
        id: createdId,
        regId: createdRegId,
        stats,
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      { error: "Unexpected error saving student registration." },
      { status: 500 }
    );
  }
}
