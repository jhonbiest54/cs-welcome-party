import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit } from "@/lib/redis/ratelimit";
import { normalizeStudentName } from "@/lib/validation/registration";
import { normalizePakPhone } from "@/lib/validation/upload";

function generateRegId(prefix: string, fiveDigits = false): string {
  const num = fiveDigits
    ? crypto.randomInt(10000, 100000)
    : crypto.randomInt(1000, 10000);
  return `${prefix}-${num}`;
}

const ownFeeActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("remind_later"),
  }),
  z.object({
    action: z.literal("prepare_own_registration"),
  }),
]);

export async function POST(request: NextRequest) {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "CR/GR authorization failed." },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const rl = await enforceRateLimit("crRegister", `cr-own:${session.userId}`);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a moment and try again." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = ownFeeActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();

  if (parsed.data.action === "remind_later") {
    const remindUntil = Date.now() + 18 * 60 * 60 * 1000;
    const { data: userLookup } = await admin.auth.admin.getUserById(session.userId);
    const existingMeta =
      (userLookup.user?.user_metadata as Record<string, unknown> | undefined) ?? {};

    await admin.auth.admin.updateUserById(session.userId, {
      user_metadata: {
        ...existingMeta,
        own_fee_remind_until: remindUntil,
      },
    });

    await admin.from("audit_log").insert({
      staff_id: session.userId,
      action: "CR_OWN_FEE_REMIND_LATER",
      target_id: session.userId,
      meta: { remindUntil: new Date(remindUntil).toISOString() },
    });

    return NextResponse.json({ ok: true, remindUntil });
  }

  // prepare_own_registration: idempotently ensure the CR's own student record exists & is linked
  if (session.profile.own_registration_id) {
    const { data: existingReg } = await admin
      .from("registrations")
      .select("id, reg_id, full_name, phone, cnic, pay_method, amount, status, created_at")
      .eq("id", session.profile.own_registration_id)
      .neq("status", "rejected")
      .maybeSingle();

    if (existingReg) {
      return NextResponse.json({ ok: true, entry: existingReg });
    }
  }

  const { data: settings } = await admin
    .from("event_settings")
    .select("fee_amount, id_prefix")
    .eq("id", 1)
    .maybeSingle();

  const feeAmount = settings?.fee_amount ?? 2000;
  const idPrefix = settings?.id_prefix ?? "AWKUM-CS-2026";

  const cleanPhone =
    normalizePakPhone(session.profile.phone ?? "") ??
    session.profile.phone?.replace(/\D/g, "") ??
    "03000000000";

  // Check if an active registration with this phone already exists
  const { data: existingByPhone } = await admin
    .from("registrations")
    .select("id, reg_id, full_name, phone, cnic, pay_method, amount, status, created_at, collected_by_staff_id")
    .eq("phone", cleanPhone)
    .in("status", ["pending", "approved", "resubmit"])
    .maybeSingle();

  if (existingByPhone) {
    if (existingByPhone.collected_by_staff_id === session.userId) {
      await admin
        .from("staff_profiles")
        .update({ own_registration_id: existingByPhone.id })
        .eq("user_id", session.userId);
      return NextResponse.json({ ok: true, entry: existingByPhone });
    }
    return NextResponse.json({
      ok: true,
      entry: {
        id: existingByPhone.id,
        reg_id: existingByPhone.reg_id,
        full_name: existingByPhone.full_name,
        phone: existingByPhone.phone,
        pay_method: existingByPhone.pay_method,
        amount: existingByPhone.amount,
        status: existingByPhone.status,
        created_at: existingByPhone.created_at,
      },
      alreadyRegistered: true,
    });
  }

  let created:
    | {
        id: string;
        reg_id: string;
        full_name: string;
        phone: string;
        cnic: string | null;
        pay_method: string;
        amount: number;
        status: string;
        created_at: string;
      }
    | null = null;

  for (let attempt = 0; attempt < 5; attempt++) {
    const regId = generateRegId(idPrefix, attempt >= 3);
    const { data: row, error } = await admin
      .from("registrations")
      .insert({
        reg_id: regId,
        full_name: session.profile.full_name,
        normalized_name: normalizeStudentName(session.profile.full_name),
        phone: cleanPhone,
        cnic: null,
        program: session.profile.assigned_program ?? "bscs",
        semester: session.profile.assigned_semester ?? 3,
        section: session.profile.assigned_section ?? "A",
        email: session.profile.email,
        photo_path: null,
        pay_method: "cash",
        collected_by_staff_id: session.userId,
        amount: feeAmount,
        agreed_terms: true,
        duplicate_warning: false,
        status: "pending",
      })
      .select("id, reg_id, full_name, phone, cnic, pay_method, amount, status, created_at")
      .single();

    if (!error && row) {
      created = row;
      break;
    }
    if (error && error.code === "23505" && error.message.includes("reg_id")) {
      continue;
    }
    return NextResponse.json(
      { error: "Could not prepare CR own fee registration." },
      { status: 400 }
    );
  }

  if (!created) {
    return NextResponse.json(
      { error: "Could not allocate Registration ID. Please try again." },
      { status: 500 }
    );
  }

  await admin
    .from("staff_profiles")
    .update({ own_registration_id: created.id })
    .eq("user_id", session.userId);

  await admin.from("audit_log").insert({
    staff_id: session.userId,
    action: "CR_OWN_FEE_PREPARED",
    target_id: created.id,
    meta: {
      regId: created.reg_id,
      amount: created.amount,
      crName: session.profile.full_name,
    },
  });

  return NextResponse.json({ ok: true, entry: created });
}
