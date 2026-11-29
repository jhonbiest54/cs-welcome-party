import "server-only";
import { revalidatePath } from "next/cache";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Ensures cash_handovers reflects manual Admin approvals of CR students
 * so CR cards, Admin overview, and CR balance stay 100% synchronized.
 */
export async function syncCrHandoverAfterApproval(
  registrationId: string,
  adminUserId: string
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data: reg } = await admin
    .from("registrations")
    .select("reg_id, collected_by_staff_id, pay_method")
    .eq("id", registrationId)
    .maybeSingle();

  if (!reg?.collected_by_staff_id || reg.pay_method !== "cash") {
    revalidateAdminAndCrPaths(reg?.collected_by_staff_id ?? null);
    return;
  }

  const crId = reg.collected_by_staff_id;
  const [{ data: approvedRegs }, { data: handovers }] = await Promise.all([
    admin
      .from("registrations")
      .select("amount")
      .eq("collected_by_staff_id", crId)
      .eq("status", "approved"),
    admin
      .from("cash_handovers")
      .select("amount")
      .eq("cr_gr_staff_id", crId),
  ]);

  const approvedTotal = (approvedRegs ?? []).reduce(
    (sum, r) => sum + (r.amount || 0),
    0
  );
  const handedOverTotal = (handovers ?? []).reduce(
    (sum, h) => sum + (h.amount || 0),
    0
  );

  const delta = approvedTotal - handedOverTotal;
  if (delta > 0) {
    await admin.from("cash_handovers").insert({
      cr_gr_staff_id: crId,
      amount: delta,
      received_by: adminUserId,
      notes: `Auto-settled on Admin approval (${reg.reg_id})`,
      handed_over_at: new Date().toISOString(),
    });
  }

  revalidateAdminAndCrPaths(crId);
}

export function revalidateAdminAndCrPaths(crId?: string | null) {
  revalidatePath("/admin");
  revalidatePath("/admin/cash");
  revalidatePath("/admin/registrations");
  revalidatePath("/cr");
  if (crId) {
    revalidatePath(`/admin/cash/${crId}`);
  }
}
