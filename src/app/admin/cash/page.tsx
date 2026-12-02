import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CR_OWN_FEE_TAG, getCrOwnFeeStates } from "@/lib/cr/own-fee";
import {
  CashHandoverClient,
  type AdminCrTransferItem,
  type CrCashSummaryItem,
} from "@/components/admin/CashHandoverClient";

export const dynamic = "force-dynamic";

export default async function AdminCashPage() {
  const profile = await requireStaffPage(["admin", "super_admin"]);
  const admin = createSupabaseAdminClient();

  const [
    { data: settings },
    { data: crList },
    { data: cashRegs },
    { data: handovers },
    { data: crTransfers },
  ] = await Promise.all([
    admin
      .from("event_settings")
      .select("cr_passes_enabled")
      .eq("id", 1)
      .maybeSingle(),
    admin
      .from("staff_profiles")
      .select(
        "user_id, full_name, role, assigned_program, assigned_semester, assigned_section"
      )
      .in("role", ["cr", "gr"])
      .order("full_name", { ascending: true }),
    admin
      .from("registrations")
      .select("id, full_name, phone, cnic, collected_by_staff_id, amount, status, created_at")
      .eq("pay_method", "cash")
      .neq("status", "rejected")
      .order("created_at", { ascending: true }),
    admin
      .from("cash_handovers")
      .select("id, cr_gr_staff_id, amount, notes, handed_over_at")
      .order("handed_over_at", { ascending: false })
      .limit(30),
    admin
      .from("cr_transfers")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const staffMap = new Map((crList ?? []).map((c) => [c.user_id, c.full_name]));
  const ownFeeStates = await getCrOwnFeeStates((crList ?? []).map((c) => c.user_id));

  const rows: CrCashSummaryItem[] = (crList ?? []).map((cr) => {
    const entries = (cashRegs ?? []).filter(
      (r) => r.collected_by_staff_id === cr.user_id
    );
    const collected = entries.reduce((acc, r) => acc + r.amount, 0);
    const approvedTotal = entries
      .filter((r) => r.status === "approved")
      .reduce((acc, r) => acc + r.amount, 0);
    const handedOver = (crTransfers ?? [])
      .filter((t) => t.cr_staff_id === cr.user_id && t.status === "approved")
      .reduce((acc, t) => acc + t.amount, 0);
    const availableCredit = Math.max(0, handedOver - approvedTotal);
    const photoReadyPendingIds = entries
      .filter((r) => r.status === "pending")
      .map((r) => r.id);

    const pendingTransfers = (crTransfers ?? [])
      .filter((t) => t.cr_staff_id === cr.user_id && t.status === "pending")
      .map((t) => ({
        id: t.id,
        amount: t.amount,
        transferMethod: t.transfer_method,
        trxId: t.trx_id,
      }));

    return {
      userId: cr.user_id,
      fullName: cr.full_name,
      role: cr.role as "cr" | "gr",
      classLabel: `${(cr.assigned_program ?? "").toUpperCase()} Sem ${cr.assigned_semester ?? ""} (${cr.assigned_section ?? ""})`,
      totalStudents: entries.length,
      photoReadyPendingIds,
      collected,
      handedOver,
      availableCredit,
      outstanding: Math.max(0, collected - handedOver),
      ownFeeStatus: ownFeeStates[cr.user_id]?.status ?? "due",
      pendingTransfers,
    };
  });

  const recentHandovers = (handovers ?? []).map((h) => ({
    id: h.id,
    crName: staffMap.get(h.cr_gr_staff_id) ?? h.cr_gr_staff_id,
    amount: h.amount,
    notes: h.notes,
    handedOverAt: h.handed_over_at,
  }));

  const transfers: AdminCrTransferItem[] = await Promise.all(
    (crTransfers ?? []).map(async (t) => {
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
        crStaffId: t.cr_staff_id,
        crName: staffMap.get(t.cr_staff_id) ?? t.cr_staff_id,
        amount: t.amount,
        transferMethod: t.transfer_method,
        trxId: t.trx_id,
        notes: t.notes,
        isOwnFee: Boolean(t.notes?.includes(CR_OWN_FEE_TAG)),
        status: t.status,
        adminNotes: t.admin_notes,
        createdAt: t.created_at,
        receiptUrl: receiptSigned.data?.signedUrl ?? null,
        adminReceiptUrl: adminReceiptSigned.data?.signedUrl ?? null,
        pendingStudents: (cashRegs ?? [])
          .filter(
            (r) =>
              r.collected_by_staff_id === t.cr_staff_id &&
              r.status === "pending"
          )
          .map((r) => ({
            id: r.id,
            fullName: r.full_name,
            phone: r.phone,
            cnic: r.cnic,
            amount: r.amount,
          })),
      };
    })
  );

  return (
    <CashHandoverClient
      rows={rows}
      recentHandovers={recentHandovers}
      transfers={transfers}
      initialCrPassesEnabled={settings?.cr_passes_enabled ?? false}
      isSuperAdmin={profile.role === "super_admin"}
    />
  );
}
