import "server-only";
import { NextResponse } from "next/server";
import { checkStaffSession, type StaffProfile } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function requireAdminApi(options?: {
  superAdminOnly?: boolean;
}): Promise<
  | { ok: true; profile: StaffProfile; userId: string }
  | { ok: false; response: NextResponse }
> {
  const session = await checkStaffSession({
    allowedRoles: options?.superAdminOnly
      ? ["super_admin"]
      : ["admin", "super_admin"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    const status = session.code === "UNAUTHENTICATED" ? 401 : 403;
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Admin authorization failed (${session.code}).` },
        { status }
      ),
    };
  }

  return {
    ok: true,
    profile: session.profile,
    userId: session.userId,
  };
}

export async function writeAuditLog(params: {
  staffId: string;
  action: string;
  targetId?: string | null;
  meta?: Record<string, unknown>;
}) {
  const admin = createSupabaseAdminClient();
  await admin.from("audit_log").insert({
    staff_id: params.staffId,
    action: params.action,
    target_id: params.targetId ?? null,
    meta: params.meta ?? null,
  });
}
