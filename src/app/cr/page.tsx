import type { Metadata } from "next";
import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getCrStats } from "@/lib/cr/stats";
import { getCrOwnFeeStates } from "@/lib/cr/own-fee";
import { listActiveAnnouncements } from "@/lib/notifications/service";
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
  ]);

  const approvedIds = (recentEntries ?? [])
    .filter((e) => e.status === "approved")
    .map((e) => e.id);

  const passUrlMap = new Map<string, { url: string | null; checkedIn: boolean }>();
  if (approvedIds.length > 0) {
    const { data: passRows } = await admin
      .from("passes")
      .select("registration_id, card_path, checked_in, revoked")
      .in("registration_id", approvedIds);

    await Promise.all(
      (passRows ?? []).map(async (p) => {
        if (p.revoked) return;
        let signedUrl: string | null = null;
        if (p.card_path && settings?.cr_passes_enabled) {
          const reg = (recentEntries ?? []).find((e) => e.id === p.registration_id);
          const safeName = (reg?.full_name ?? "student").replace(/[^a-zA-Z0-9_-]+/g, "_");
          const { data: signed } = await admin.storage
            .from("cards")
            .createSignedUrl(p.card_path, 300, {
              download: `${safeName}-${reg?.reg_id ?? "pass"}.png`,
            });
          signedUrl = signed?.signedUrl ?? null;
        }
        passUrlMap.set(p.registration_id, {
          url: signedUrl,
          checkedIn: Boolean(p.checked_in),
        });
      })
    );
  }

  const transferItems = await Promise.all(
    (transfers ?? []).map(async (t) => {
      const [receiptSigned, adminReceiptSigned] = await Promise.all([
        t.receipt_path
          ? admin.storage.from("receipts").createSignedUrl(t.receipt_path, 300)
          : Promise.resolve({ data: null }),
        t.admin_receipt_path
          ? admin.storage.from("receipts").createSignedUrl(t.admin_receipt_path, 300)
          : Promise.resolve({ data: null }),
      ]);
      return {
        id: t.id,
        amount: t.amount,
        transferMethod: t.transfer_method,
        trxId: t.trx_id,
        notes: t.notes,
        status: t.status,
        adminNotes: t.admin_notes,
        createdAt: t.created_at,
        reviewedAt: t.reviewed_at,
        receiptUrl: receiptSigned.data?.signedUrl ?? null,
        adminReceiptUrl: adminReceiptSigned.data?.signedUrl ?? null,
      };
    })
  );

  const userMeta =
    (authUserRes?.user?.user_metadata as Record<string, unknown> | undefined) ??
    {};
  const mustChangePassword = Boolean(userMeta.must_change_password);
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
      mustChangePassword={mustChangePassword}
      initialShowOnboarding={!mustChangePassword && !onboardingSeen}
      initialOwnFeeStatus={ownFeeState.status}
      initialOwnRegistrationId={ownFeeState.ownRegistrationId}
      initialOwnFeeRemindUntil={ownFeeRemindUntil}
      initialAnnouncements={initialAnnouncements}
      initialCount={stats.count}
      initialTotalCash={stats.totalCash}
      paymentAccounts={paymentAccounts ?? []}
      initialEntries={(recentEntries ?? []).map((e) => {
        const passMeta = passUrlMap.get(e.id);
        return {
          id: e.id,
          regId: e.reg_id,
          fullName: e.full_name,
          phone: e.phone,
          cnic: e.cnic,
          payMethod: e.pay_method,
          amount: e.amount,
          status: e.status,
          createdAt: e.created_at,
          passDownloadUrl: passMeta?.url ?? null,
          checkedIn: passMeta?.checkedIn ?? false,
        };
      })}
      initialTransfers={transferItems}
    />
  );
}
