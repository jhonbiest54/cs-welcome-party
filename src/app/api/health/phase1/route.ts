import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getRedisClient } from "@/lib/redis/ratelimit";
import { getPublicEnv } from "@/lib/env";
import { requireAdminApi } from "@/lib/admin/auth";

export async function GET() {
  const auth = await requireAdminApi({ superAdminOnly: true });
  if (!auth.ok) return auth.response;

  const checks: Record<string, boolean | string> = {
    redis: false,
    schemaApplied: false,
    privateBucketsReady: false,
    googleOAuthEnabled: false,
  };

  try {
    const redis = getRedisClient();
    const pong = await redis.ping();
    checks.redis = pong === "PONG";
  } catch {
    checks.redis = false;
  }

  try {
    const admin = createSupabaseAdminClient();
    const { error: settingsErr } = await admin
      .from("event_settings")
      .select("id")
      .limit(1);
    checks.schemaApplied = !settingsErr;

    const { data: buckets } = await admin.storage.listBuckets();
    const required = ["photos", "receipts", "cards", "backups"];
    checks.privateBucketsReady = required.every((name) =>
      buckets?.some((b) => b.name === name && b.public === false)
    );
  } catch {
    checks.schemaApplied = false;
    checks.privateBucketsReady = false;
  }

  try {
    const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = getPublicEnv();
    const res = await fetch(`${NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: NEXT_PUBLIC_SUPABASE_ANON_KEY },
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { external?: { google?: boolean } };
      checks.googleOAuthEnabled = Boolean(data.external?.google);
    }
  } catch {
    checks.googleOAuthEnabled = false;
  }

  return NextResponse.json({
    phase: 1,
    status:
      checks.redis && checks.schemaApplied && checks.privateBucketsReady
        ? "ready"
        : "partial",
    checks,
  });
}
