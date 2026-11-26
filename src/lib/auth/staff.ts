import "server-only";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  CrOnboardingStatus,
  ProgramType,
  StaffRole,
} from "@/types/database";

export type { StaffRole, ProgramType, CrOnboardingStatus };

export interface StaffProfile {
  user_id: string;
  email: string;
  full_name: string;
  role: StaffRole;
  assigned_program: ProgramType | null;
  assigned_semester: number | null;
  assigned_section: "A" | "B" | "C" | null;
  phone: string | null;
  photo_path: string | null;
  onboarding_status: CrOnboardingStatus;
  own_registration_id: string | null;
  reject_reason: string | null;
  active: boolean;
  created_at: string;
}

export type StaffAuthErrorCode =
  | "UNAUTHENTICATED"
  | "PROFILE_NOT_FOUND"
  | "ACCOUNT_INACTIVE"
  | "ROLE_FORBIDDEN"
  | "MFA_REQUIRED"
  | "CR_ONBOARDING_PENDING";

export type StaffCheckResult =
  | {
      ok: true;
      userId: string;
      email: string;
      profile: StaffProfile;
      aal: "aal1" | "aal2" | null;
    }
  | {
      ok: false;
      code: StaffAuthErrorCode;
      profile?: StaffProfile;
      aal?: "aal1" | "aal2" | null;
    };

/**
 * Verifies authenticated staff session directly against Postgres `staff_profiles`,
 * NEVER trusting `auth.users.user_metadata`.
 */
export async function checkStaffSession(options?: {
  allowedRoles?: StaffRole[];
  requireAdminAal2?: boolean;
  allowCrWaitlistStatus?: boolean;
}): Promise<StaffCheckResult> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { ok: false, code: "UNAUTHENTICATED" };
  }

  const admin = createSupabaseAdminClient();
  const { data: profile, error: profileError } = await admin
    .from("staff_profiles")
    .select(
      "user_id, email, full_name, role, assigned_program, assigned_semester, assigned_section, phone, photo_path, onboarding_status, own_registration_id, reject_reason, active, created_at"
    )
    .eq("user_id", user.id)
    .maybeSingle<StaffProfile>();

  if (profileError || !profile) {
    return { ok: false, code: "PROFILE_NOT_FOUND" };
  }

  if (options?.allowedRoles && !options.allowedRoles.includes(profile.role)) {
    return { ok: false, code: "ROLE_FORBIDDEN" };
  }

  const isCrGr = profile.role === "cr" || profile.role === "gr";

  if (isCrGr) {
    // If they were active and later deactivated by admin, revoke immediately
    if (profile.onboarding_status === "active" && !profile.active) {
      return { ok: false, code: "ACCOUNT_INACTIVE", profile };
    }

    // If they are still in onboarding (waitlist / fee_required / fee_submitted / rejected)
    if (profile.onboarding_status !== "active" || !profile.active) {
      if (options?.allowCrWaitlistStatus) {
        return {
          ok: true,
          userId: user.id,
          email: user.email ?? profile.email,
          profile,
          aal: null,
        };
      }
      return { ok: false, code: "CR_ONBOARDING_PENDING", profile };
    }
  } else if (!profile.active) {
    return { ok: false, code: "ACCOUNT_INACTIVE", profile };
  }

  const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const currentAal = (aalData?.currentLevel as "aal1" | "aal2" | undefined) ?? null;

  const isAdminRole = profile.role === "admin" || profile.role === "super_admin";
  if (options?.requireAdminAal2 !== false && isAdminRole && currentAal !== "aal2") {
    return { ok: false, code: "MFA_REQUIRED", aal: currentAal };
  }

  return {
    ok: true,
    userId: user.id,
    email: user.email ?? profile.email,
    profile,
    aal: currentAal,
  };
}

/**
 * Server Component / page guard with deterministic redirects.
 */
export async function requireStaffPage(
  allowedRoles: StaffRole[],
  options?: { allowCrWaitlistStatus?: boolean }
): Promise<StaffProfile> {
  const res = await checkStaffSession({
    allowedRoles,
    requireAdminAal2: true,
    allowCrWaitlistStatus: options?.allowCrWaitlistStatus,
  });
  if (!res.ok) {
    if (res.code === "UNAUTHENTICATED") redirect("/login");
    if (res.code === "MFA_REQUIRED") redirect("/auth/mfa");
    if (res.code === "CR_ONBOARDING_PENDING") redirect("/cr/status");
    if (res.code === "ACCOUNT_INACTIVE") redirect("/unauthorized?reason=inactive");
    if (res.code === "PROFILE_NOT_FOUND") redirect("/unauthorized?reason=no_profile");
    redirect("/unauthorized?reason=forbidden");
  }
  return res.profile;
}
