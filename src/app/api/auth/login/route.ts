import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import type { CrOnboardingStatus, StaffRole } from "@/types/database";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(160),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
});

export async function POST(request: NextRequest) {
  try {
    const ipHash = hashClientIp(request.headers.get("x-forwarded-for"));
    const rl = await enforceRateLimit("login", ipHash);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid login details" },
        { status: 400 }
      );
    }

    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email.toLowerCase(),
      password: parsed.data.password,
    });

    if (error || !data.user) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data: profile } = await admin
      .from("staff_profiles")
      .select("role, active, onboarding_status")
      .eq("user_id", data.user.id)
      .maybeSingle<{
        role: StaffRole;
        active: boolean;
        onboarding_status: CrOnboardingStatus;
      }>();

    if (!profile) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { error: "No staff or CR/GR profile found for this account." },
        { status: 403 }
      );
    }

    if (profile.role === "cr" || profile.role === "gr") {
      // Previously active CR/GR deactivated by Admin
      if (profile.onboarding_status === "active" && !profile.active) {
        await supabase.auth.signOut();
        return NextResponse.json(
          { error: "Your CR/GR account has been deactivated by an administrator." },
          { status: 403 }
        );
      }

      if (profile.onboarding_status === "active" && profile.active) {
        return NextResponse.json({
          ok: true,
          role: profile.role,
          next: "/cr",
        });
      }

      // Waiting list, fee_required, fee_submitted, or rejected -> route to status gate
      return NextResponse.json({
        ok: true,
        role: profile.role,
        next: "/cr/status",
      });
    }

    if (!profile.active) {
      await supabase.auth.signOut();
      return NextResponse.json(
        { error: "This staff account is inactive." },
        { status: 403 }
      );
    }

    if (profile.role === "admin" || profile.role === "super_admin") {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      return NextResponse.json({
        ok: true,
        role: profile.role,
        next: aal?.currentLevel === "aal2" ? "/admin" : "/auth/mfa",
      });
    }

    if (profile.role === "scanner") {
      return NextResponse.json({
        ok: true,
        role: profile.role,
        next: "/scanner",
      });
    }

    await supabase.auth.signOut();
    return NextResponse.json({ error: "Access denied." }, { status: 403 });
  } catch {
    return NextResponse.json(
      { error: "Unable to process login request." },
      { status: 500 }
    );
  }
}
