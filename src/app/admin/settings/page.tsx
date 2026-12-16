import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getCrApplicationsOpen } from "@/lib/settings/app-toggles";
import { getOnlinePaymentConfig } from "@/lib/settings/payment-config";
import { getPassDesignConfig } from "@/lib/pass/design-server";
import { SettingsManagerClient } from "@/components/admin/SettingsManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  const profile = await requireStaffPage(["admin", "super_admin"]);
  const admin = createSupabaseAdminClient();

  const [
    { data: settings },
    { data: accounts },
    crApplicationsOpen,
    onlinePaymentConfig,
    passDesign,
    backupListRes,
  ] = await Promise.all([
    admin.from("event_settings").select("*").eq("id", 1).single(),
    admin
      .from("payment_accounts")
      .select("*")
      .order("sort_order", { ascending: true }),
    getCrApplicationsOpen(),
    getOnlinePaymentConfig(),
    getPassDesignConfig(),
    profile.role === "super_admin"
      ? admin.storage
          .from("backups")
          .list("daily", { limit: 1, sortBy: { column: "created_at", order: "desc" } })
          .catch(() => ({ data: null }))
      : Promise.resolve({ data: null }),
  ]);

  const latestBackupAt = backupListRes?.data?.[0]?.created_at ?? null;

  if (!settings) {
    throw new Error("Missing event_settings row id=1");
  }

  const { count: stalePassesCount } = await admin
    .from("passes")
    .select("*", { count: "exact", head: true })
    .lt("card_version", settings.card_version ?? 1)
    .eq("revoked", false);

  return (
    <SettingsManagerClient
      settings={settings}
      accounts={accounts ?? []}
      initialCrApplicationsOpen={crApplicationsOpen}
      initialOnlinePaymentConfig={onlinePaymentConfig}
      initialPassDesign={passDesign}
      initialStalePassesCount={stalePassesCount ?? 0}
      currentUserId={profile.user_id}
      isSuperAdmin={profile.role === "super_admin"}
      latestBackupAt={latestBackupAt}
    />
  );
}
