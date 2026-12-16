import type { Metadata } from "next";
import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getCrStats } from "@/lib/cr/stats";
import { getCrOwnFeeStates } from "@/lib/cr/own-fee";
import {
  buildCrEntriesAndTransfers,
  getCrHandedOverRegistrationIds,
} from "@/lib/cr/portal-data";
import { listActiveAnnouncements } from "@/lib/notifications/service";
import {
  buildPublicOnlinePaymentNotice,
  getOnlinePaymentConfig,
  mergeEffectivePaymentAccounts,
} from "@/lib/settings/payment-config";
import { CrCashDesk } from "@/components/cr/CrCashDesk";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function CrCashPortalPage() {
  const profile = await requireStaffPage(["cr", "gr"]);

  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  const [
    { data: authUserRes },
    { data: settings },
    stats,
    { data: paymentAccounts },
    { data: recentEntries },
    { data: transfers },
    ownFeeMap,
    initialAnnouncements,
    paymentConfig,
  ] = await Promise.all([
    supabase.auth.getUser(),
    admin
      .from("event_settings")
      .select("fee_amount, registration_open, cash_submissions_open, cr_passes_enabled, admin_contact_phone")
      .eq("id", 1)
      .maybeSingle(),
    getCrStats(profile.user_id),
    admin
      .from("payment_accounts")
      .select("id, method, label, account_title, account_number, bank_name, iban")
      .eq("active", true)
      .order("sort_order", { ascending: true }),
    admin
      .from("registrations")
      .select("id, reg_id, full_name, phone, cnic, pay_method, amount, status, created_at")
      .eq("collected_by_staff_id", profile.user_id)
      .order("created_at", { ascending: false }),
    admin
      .from("cr_transfers")
      .select("*")
      .eq("cr_staff_id", profile.user_id)
      .order("created_at", { ascending: false })
      .limit(100),
    getCrOwnFeeStates([profile.user_id]),
    listActiveAnnouncements(profile.user_id),
    getOnlinePaymentConfig(),
  ]);

  const effectivePaymentAccounts = mergeEffectivePaymentAccounts(
    paymentAccounts ?? [],
    paymentConfig
  );
  const onlinePaymentNotice = buildPublicOnlinePaymentNotice(paymentConfig);

  const { entries, transfers: transferItems } = await buildCrEntriesAndTransfers({
    recentEntries: recentEntries ?? [],
    transfers: transfers ?? [],
    crPassesEnabled: Boolean(settings?.cr_passes_enabled),
  });

  const approvedIds = entries
    .filter((e) => e.status === "approved")
    .map((e) => e.id);
  const initialHandedOverRegistrationIds = await getCrHandedOverRegistrationIds(
    profile.user_id,
    approvedIds
  );

  const userMeta =
    (authUserRes?.user?.user_metadata as Record<string, unknown> | undefined) ??
    {};
  const onboardingSeen = Boolean(userMeta.onboarding_seen);
  const ownFeeRemindUntil =
    typeof userMeta.own_fee_remind_until === "number"
      ? userMeta.own_fee_remind_until
      : 0;
  const ownFeeState = ownFeeMap[profile.user_id] ?? {
    status: "due" as const,
    ownRegistrationId: profile.own_registration_id ?? null,
  };

  return (
    <CrCashDesk
      staffUserId={profile.user_id}
      staffName={profile.full_name}
      role={profile.role === "gr" ? "gr" : "cr"}
      assignedProgram={profile.assigned_program ?? "bscs"}
      assignedSemester={profile.assigned_semester ?? 1}
      assignedSection={profile.assigned_section ?? "A"}
      feeAmount={settings?.fee_amount ?? 2000}
      cashOpen={(settings?.registration_open ?? true) && (settings?.cash_submissions_open ?? true)}
      crPassesEnabled={settings?.cr_passes_enabled ?? false}
      adminContactPhone={settings?.admin_contact_phone ?? "03341043109"}
      initialShowOnboarding={!onboardingSeen}
      initialOwnFeeStatus={ownFeeState.status}
      initialOwnRegistrationId={ownFeeState.ownRegistrationId}
      initialOwnFeeRemindUntil={ownFeeRemindUntil}
      initialAnnouncements={initialAnnouncements}
      initialCount={stats.count}
      initialTotalCash={stats.totalCash}
      paymentAccounts={effectivePaymentAccounts}
      onlinePaymentNotice={onlinePaymentNotice}
      initialEntries={entries}
      initialTransfers={transferItems}
      initialHandedOverRegistrationIds={initialHandedOverRegistrationIds}
    />
  );
}
