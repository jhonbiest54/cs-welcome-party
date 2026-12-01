import "server-only";
import { NextResponse } from "next/server";
import { checkStaffSession, type StaffProfile } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";

export async function requireScannerApi(ipHeader: string | null): Promise<
  | {
      ok: true;
      userId: string;
      profile: StaffProfile;
      strictQrOnly: boolean;
    }
  | { ok: false; response: NextResponse }
> {
  const rl = await enforceRateLimit("scan", hashClientIp(ipHeader));
  if (!rl.allowed) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Scan rate limit exceeded. Slow down briefly." },
        { status: 429 }
      ),
    };
  }

  const session = await checkStaffSession({
    allowedRoles: ["scanner", "admin", "super_admin"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    const status = session.code === "UNAUTHENTICATED" ? 401 : 403;
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Scanner access denied (${session.code}).` },
        { status }
      ),
    };
  }

  const admin = createSupabaseAdminClient();
  const { data: settings } = await admin
    .from("event_settings")
    .select("scanner_enabled, strict_qr_only")
    .eq("id", 1)
    .single();

  if (!settings?.scanner_enabled) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Gate scanner is currently disabled by administrator." },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    userId: session.userId,
    profile: session.profile,
    strictQrOnly: Boolean(settings.strict_qr_only),
  };
}
