import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { checkStaffSession } from "@/lib/auth/staff";
import { enforceRateLimit } from "@/lib/redis/ratelimit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { recordStaffPasswordSnapshot } from "@/lib/security/staff-credential-vault";

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: z
      .string()
      .min(8, "New password must be at least 8 characters")
      .max(128, "Password is too long")
      .refine((p) => /[A-Z]/.test(p), {
        message: "New password must include at least one uppercase letter",
      })
      .refine((p) => /[a-z]/.test(p), {
        message: "New password must include at least one lowercase letter",
      })
      .refine((p) => /[0-9]/.test(p), {
        message: "New password must include at least one number",
      }),
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "New passwords do not match",
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "New password must be different from your current password",
  });

export async function POST(request: NextRequest) {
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

  const rl = await enforceRateLimit("changePassword", session.userId);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many password attempts. Please try again in 10 minutes." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid password details." },
      { status: 400 }
    );
  }

  const { currentPassword, newPassword } = parsed.data;

  // Verify current password using an isolated stateless client
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return NextResponse.json(
      { error: "Authentication service misconfigured." },
      { status: 500 }
    );
  }

  const verifier = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: verifyErr } = await verifier.auth.signInWithPassword({
    email: session.email,
    password: currentPassword,
  });
  if (verifyErr) {
    return NextResponse.json(
      { error: "Current password is incorrect." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: userLookup } = await admin.auth.admin.getUserById(
    session.userId
  );
  const existingMeta =
    (userLookup.user?.user_metadata as Record<string, unknown> | undefined) ??
    {};

  const { error: updateErr } = await admin.auth.admin.updateUserById(
    session.userId,
    {
      password: newPassword,
      user_metadata: {
        ...existingMeta,
        must_change_password: false,
        onboarding_seen: false,
      },
    }
  );

  if (updateErr) {
    return NextResponse.json(
      { error: updateErr.message || "Could not update password." },
      { status: 500 }
    );
  }

  // Refresh the cookie-backed session so the user stays signed in seamlessly
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signInWithPassword({
    email: session.email,
    password: newPassword,
  });

  await recordStaffPasswordSnapshot(session.userId, newPassword, session.userId);

  return NextResponse.json({ ok: true });
}
