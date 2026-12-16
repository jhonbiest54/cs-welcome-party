import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { issueOrRegeneratePassForRegistration } from "@/lib/pass/renderer";

export async function POST() {
  const auth = await requireAdminApi({ superAdminOnly: true });
  if (!auth.ok) return auth.response;

  const admin = createSupabaseAdminClient();
  const { data: settings } = await admin
    .from("event_settings")
    .select("card_version")
    .eq("id", 1)
    .single();

  const targetVersion = settings?.card_version ?? 1;

  const { data: stalePasses } = await admin
    .from("passes")
    .select("registration_id")
    .lt("card_version", targetVersion)
    .eq("revoked", false)
    .limit(20);

  const batch = stalePasses ?? [];
  let regeneratedCount = 0;

  for (let i = 0; i < batch.length; i += 4) {
    const chunk = batch.slice(i, i + 4);
    await Promise.all(
      chunk.map(async (row) => {
        try {
          await issueOrRegeneratePassForRegistration({
            registrationId: row.registration_id,
            adminUserId: auth.userId,
            rotateSalt: false,
          });
          regeneratedCount++;
        } catch {
          // Skip if photo is missing or registration not eligible
        }
      })
    );
  }

  const { count: remainingStaleCount } = await admin
    .from("passes")
    .select("*", { count: "exact", head: true })
    .lt("card_version", targetVersion)
    .eq("revoked", false);

  await writeAuditLog({
    staffId: auth.userId,
    action: "REGENERATE_STALE_CARDS",
    meta: {
      targetVersion,
      regeneratedCount,
      remainingStaleCount: remainingStaleCount ?? 0,
    },
  });

  return NextResponse.json({
    ok: true,
    regeneratedCount,
    remainingStaleCount: remainingStaleCount ?? 0,
  });
}
