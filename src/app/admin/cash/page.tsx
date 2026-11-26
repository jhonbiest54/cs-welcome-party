import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  CashHandoverClient,
  type CrCashSummaryItem,
} from "@/components/admin/CashHandoverClient";

export const dynamic = "force-dynamic";

export default async function AdminCashPage() {
  const admin = createSupabaseAdminClient();

  const [{ data: crList }, { data: cashRegs }, { data: handovers }] =
    await Promise.all([
      admin
        .from("staff_profiles")
        .select(
          "user_id, full_name, role, assigned_program, assigned_semester, assigned_section"
        )
        .in("role", ["cr", "gr"])
        .order("full_name", { ascending: true }),
      admin
        .from("registrations")
        .select("id, collected_by_staff_id, amount, status, photo_path")
        .eq("pay_method", "cash")
        .neq("status", "rejected"),
      admin
        .from("cash_handovers")
        .select("id, cr_gr_staff_id, amount, notes, handed_over_at")
        .order("handed_over_at", { ascending: false })
        .limit(30),
    ]);

  const staffMap = new Map((crList ?? []).map((c) => [c.user_id, c.full_name]));

  const rows: CrCashSummaryItem[] = (crList ?? []).map((cr) => {
    const entries = (cashRegs ?? []).filter(
      (r) => r.collected_by_staff_id === cr.user_id
    );
    const collected = entries.reduce((acc, r) => acc + r.amount, 0);
    const handedOver = (handovers ?? [])
      .filter((h) => h.cr_gr_staff_id === cr.user_id)
      .reduce((acc, h) => acc + h.amount, 0);
    const photoReadyPendingIds = entries
      .filter((r) => r.status === "pending" && Boolean(r.photo_path))
      .map((r) => r.id);

    return {
      userId: cr.user_id,
      fullName: cr.full_name,
      role: cr.role as "cr" | "gr",
      classLabel: `${(cr.assigned_program ?? "").toUpperCase()} Sem ${cr.assigned_semester ?? ""} (${cr.assigned_section ?? ""})`,
      totalStudents: entries.length,
      photoReadyPendingIds,
      collected,
      handedOver,
      outstanding: collected - handedOver,
    };
  });

  const recentHandovers = (handovers ?? []).map((h) => ({
    id: h.id,
    crName: staffMap.get(h.cr_gr_staff_id) ?? h.cr_gr_staff_id,
    amount: h.amount,
    notes: h.notes,
    handedOverAt: h.handed_over_at,
  }));

  return <CashHandoverClient rows={rows} recentHandovers={recentHandovers} />;
}
