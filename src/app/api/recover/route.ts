import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import { normalizePakPhone } from "@/lib/validation/upload";
import { normalizeStudentName } from "@/lib/validation/registration";

const recoverSchema = z.object({
  phone: z.string().trim().min(10).max(20),
  fullName: z.string().trim().min(3).max(80),
  turnstileToken: z.string().optional().default(""),
});

const GENERIC_RECOVER_ERROR =
  "No registration matched that exact full name and mobile number.";

export async function POST(request: NextRequest) {
  try {
    const ipRaw = request.headers.get("x-forwarded-for");
    const ipHash = hashClientIp(ipRaw);

    const rl = await enforceRateLimit("recover", ipHash);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error:
            "Too many recovery attempts. Please wait 15 minutes or contact the event coordinator.",
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = recoverSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: GENERIC_RECOVER_ERROR },
        { status: 404 }
      );
    }

    const turnstile = await verifyTurnstileToken(
      parsed.data.turnstileToken,
      ipRaw
    );
    if (!turnstile.ok) {
      return NextResponse.json(
        { error: turnstile.error ?? "Security verification failed." },
        { status: 400 }
      );
    }

    const phone = normalizePakPhone(parsed.data.phone);
    const normalizedName = normalizeStudentName(parsed.data.fullName);
    if (!phone || normalizedName.length < 3) {
      return NextResponse.json(
        { error: GENERIC_RECOVER_ERROR },
        { status: 404 }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("registrations")
      .select("reg_id, status")
      .eq("phone", phone)
      .eq("normalized_name", normalizedName)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json(
        { error: GENERIC_RECOVER_ERROR },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ok: true,
      regId: data.reg_id,
      status: data.status,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to recover Registration ID right now." },
      { status: 500 }
    );
  }
}
