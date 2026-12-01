import { NextResponse } from "next/server";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function POST() {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr", "scanner"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "Staff authorization failed." },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: userLookup } = await admin.auth.admin.getUserById(
    session.userId
  );
  const existingMeta =
    (userLookup.user?.user_metadata as Record<string, unknown> | undefined) ??
    {};

  await admin.auth.admin.updateUserById(session.userId, {
    user_metadata: {
      ...existingMeta,
      onboarding_seen: true,
    },
  });

  return NextResponse.json({ ok: true });
}
