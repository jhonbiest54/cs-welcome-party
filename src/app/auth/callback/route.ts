import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

interface AllowlistRow {
  id: string;
  email: string;
  full_name: string;
  role: "cr" | "gr";
  assigned_program: "bscs" | "bsai" | "bsse" | "bscys";
  assigned_semester: number;
  assigned_section: "A" | "B" | "C";
  active: boolean;
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (!code) {
    return NextResponse.redirect(`${origin}/unauthorized?reason=oauth_missing_code`);
  }

  const supabase = await createSupabaseServerClient();
  const { data: sessionData, error: exchangeError } =
    await supabase.auth.exchangeCodeForSession(code);

  if (exchangeError || !sessionData.user) {
    return NextResponse.redirect(`${origin}/unauthorized?reason=oauth_failed`);
  }

  const user = sessionData.user;
  const googleIdentity = user.identities?.find((id) => id.provider === "google");
  const emailVerified =
    googleIdentity?.identity_data?.email_verified === true ||
    user.user_metadata?.email_verified === true;

  const email = user.email?.trim().toLowerCase();

  if (!email || !emailVerified) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/unauthorized?reason=unverified_email`);
  }

  const admin = createSupabaseAdminClient();
  const { data: allowRow, error: allowError } = await admin
    .from("staff_allowlist")
    .select(
      "id, email, full_name, role, assigned_program, assigned_semester, assigned_section, active"
    )
    .eq("email", email)
    .eq("active", true)
    .maybeSingle<AllowlistRow>();

  if (allowError || !allowRow) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/unauthorized?reason=not_allowlisted`);
  }

  // Respect existing deactivation in staff_profiles if admin revoked the user
  const { data: existingProfile } = await admin
    .from("staff_profiles")
    .select("active")
    .eq("user_id", user.id)
    .maybeSingle<{ active: boolean }>();

  if (existingProfile && existingProfile.active === false) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/unauthorized?reason=inactive`);
  }

  const { error: upsertError } = await admin.from("staff_profiles").upsert(
    {
      user_id: user.id,
      email: allowRow.email,
      full_name: allowRow.full_name,
      role: allowRow.role,
      assigned_program: allowRow.assigned_program,
      assigned_semester: allowRow.assigned_semester,
      assigned_section: allowRow.assigned_section,
      onboarding_status: "active",
      active: true,
    },
    { onConflict: "user_id" }
  );

  if (upsertError) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/unauthorized?reason=profile_sync_failed`);
  }

  return NextResponse.redirect(`${origin}/cr`);
}
