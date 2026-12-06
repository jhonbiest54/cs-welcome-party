import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";

/**
 * Lightweight daily Supabase keep-alive ping to prevent free-tier inactivity pausing.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  const [{ data, error }, { data: buckets, error: storageErr }] =
    await Promise.all([
      admin.from("event_settings").select("id, card_version").eq("id", 1).maybeSingle(),
      admin.storage.listBuckets(),
    ]);

  if (error || storageErr) {
    return NextResponse.json(
      {
        ok: false,
        dbOk: !error,
        storageOk: !storageErr,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    pingedAt: new Date().toISOString(),
    settingsId: data?.id ?? null,
    bucketCount: buckets?.length ?? 0,
  });
}
