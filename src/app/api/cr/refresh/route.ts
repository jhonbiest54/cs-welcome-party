import { NextResponse } from "next/server";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getCrStats } from "@/lib/cr/stats";
import { getCrOwnFeeStates } from "@/lib/cr/own-fee";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  const [
    { data: settings },
    stats,
    { data: recentEntries },
    { data: transfers },
    ownFeeMap,
  ] = await Promise.all([
    admin
      .from("event_settings")
      .select("fee_amount, registration_open, cash_submissions_open, cr_passes_enabled")
      .eq("id", 1)
      .maybeSingle(),
    getCrStats(session.userId),
    admin
      .from("registrations")
      .select("id, reg_id, full_name, phone, cnic, pay_method, amount, status, created_at")
      .eq("collected_by_staff_id", session.userId)
      .order("created_at", { ascending: false }),
    admin
      .from("cr_transfers")
      .select("*")
      .eq("cr_staff_id", session.userId)
      .order("created_at", { ascending: false })
      .limit(100),
    getCrOwnFeeStates([session.userId]),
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

  const ownFeeState = ownFeeMap[session.userId] ?? {
    status: "due" as const,
    ownRegistrationId: session.profile.own_registration_id ?? null,
  };

  return NextResponse.json(
    {
      ok: true,
      count: stats.count,
      totalCash: stats.totalCash,
      cashOpen:
        (settings?.registration_open ?? true) &&
        (settings?.cash_submissions_open ?? true),
      crPassesEnabled: settings?.cr_passes_enabled ?? false,
      ownFeeStatus: ownFeeState.status,
      ownRegistrationId: ownFeeState.ownRegistrationId,
      entries: (recentEntries ?? []).map((e) => {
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
      }),
      transfers: transferItems,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
