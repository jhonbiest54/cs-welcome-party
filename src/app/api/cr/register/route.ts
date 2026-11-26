import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import { normalizePakPhone } from "@/lib/validation/upload";
import { normalizeStudentName } from "@/lib/validation/registration";
import { getCrStats } from "@/lib/cr/stats";

const crCashSchema = z.object({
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
  email: z
    .string()
    .trim()
    .email("Enter a valid email address")
    .max(160)
    .optional()
    .or(z.literal("")),
  photoPath: z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine((p) => !p || p.startsWith("online/"), {
      message: "Invalid photo path",
    }),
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
      return NextResponse.json(
        { error: "Unauthorized. Active CR/GR session required." },
        { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
      );
    }

    const { profile, userId } = session;
    if (
      !profile.assigned_program ||
      !profile.assigned_semester ||
      !profile.assigned_section
    ) {
      return NextResponse.json(
        { error: "CR/GR class assignment is incomplete. Contact admin." },
        { status: 403 }
      );
    }

    // Per-CR hourly submission limit (30/hr)
    const rl = await enforceRateLimit("crRegister", userId);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error:
            "Hourly CR/GR cash submission limit reached (30/hr). Contact admin if you need a higher limit.",
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = crCashSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid student details." },
        { status: 400 }
      );
    }

    const normalizedPhone = normalizePakPhone(parsed.data.phone);
    if (!normalizedPhone) {
      return NextResponse.json(
        { error: "Enter a valid Pakistani mobile number." },
        { status: 400 }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data: settings, error: settingsErr } = await admin
      .from("event_settings")
      .select(
        "fee_amount, cash_submissions_open, registration_deadline, max_seats, id_prefix"
      )
      .eq("id", 1)
      .maybeSingle();

    if (settingsErr || !settings) {
      return NextResponse.json(
        { error: "Event settings unavailable." },
        { status: 500 }
      );
    }

    if (!settings.cash_submissions_open) {
      return NextResponse.json(
        { error: "CR/GR cash submissions are currently closed by admin." },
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

    let verifiedPhotoPath: string | null = null;
    if (parsed.data.photoPath) {
      const { data: signed, error: signErr } = await admin.storage
        .from("photos")
        .createSignedUrl(parsed.data.photoPath, 30);
      if (signErr || !signed?.signedUrl) {
        return NextResponse.json(
          { error: "Uploaded student photo could not be verified. Please re-upload." },
          { status: 400 }
        );
      }
      verifiedPhotoPath = parsed.data.photoPath;
    }

    // Generic error on duplicate active phone so CRs cannot probe whether a phone is registered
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

    // Double-payment warning across same normalized_name + locked CR class
    const normalizedName = normalizeStudentName(parsed.data.fullName);
    const { data: dupMatches } = await admin
      .from("registrations")
      .select("id")
      .eq("normalized_name", normalizedName)
      .eq("program", profile.assigned_program)
      .eq("semester", profile.assigned_semester)
      .eq("section", profile.assigned_section)
      .neq("status", "rejected");

    const hasDupWarning = Boolean(dupMatches && dupMatches.length > 0);
    const ipHash = hashClientIp(request.headers.get("x-forwarded-for"));

    let createdRegId: string | null = null;

    for (let attempt = 0; attempt < 10; attempt++) {
      const candidateId = generateRegId(
        settings.id_prefix || "AWKUM-CS-2026",
        attempt >= 7
      );

      const { data: inserted, error: insertErr } = await admin
        .from("registrations")
        .insert({
          reg_id: candidateId,
          full_name: parsed.data.fullName.trim().replace(/\s+/g, " "),
          normalized_name: normalizedName,
          phone: normalizedPhone,
          email: parsed.data.email?.trim() || null,
          program: profile.assigned_program,
          semester: profile.assigned_semester,
          section: profile.assigned_section,
          photo_path: verifiedPhotoPath,
          pay_method: "cash",
          collected_by_staff_id: userId,
          amount: settings.fee_amount,
          agreed_terms: true,
          duplicate_warning: hasDupWarning,
          ip_hash: ipHash,
          status: "pending",
        })
        .select("reg_id")
        .single();

      if (!insertErr && inserted) {
        createdRegId = inserted.reg_id;
        break;
      }

      if (insertErr?.code === "23505") {
        if (insertErr.message.toLowerCase().includes("uq_reg_active_phone")) {
          return NextResponse.json({ error: GENERIC_DUP_MSG }, { status: 409 });
        }
        continue;
      }

      return NextResponse.json(
        { error: "Unable to record cash registration. Please try again." },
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

    const stats = await getCrStats(userId);

    return NextResponse.json({
      ok: true,
      regId: createdRegId,
      hasPhoto: Boolean(verifiedPhotoPath),
      stats,
    });
  } catch {
    return NextResponse.json(
      { error: "Unexpected error submitting cash registration." },
      { status: 500 }
    );
  }
}
