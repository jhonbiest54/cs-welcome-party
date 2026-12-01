import "server-only";
import { revalidatePath } from "next/cache";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Enforces that a CR-submitted student cannot be approved until the CR's
 * payment settlement has been approved by Admin (`cash_handovers >= approved + reg.amount`).
 */
export async function assertCrPaymentSettledForApproval(
  registrationId: string
): Promise<string | null> {
  const admin = createSupabaseAdminClient();
  const { data: reg } = await admin
    .from("registrations")
    .select("collected_by_staff_id, status, amount")
    .eq("id", registrationId)
    .maybeSingle();

  if (!reg) {
    throw new Error("REGISTRATION_NOT_FOUND");
  }

  const crId = reg.collected_by_staff_id;
  if (!crId || reg.status === "approved") {
    return crId ?? null;
  }

  const [{ data: approvedTransfers }, { data: approvedRegs }] = await Promise.all([
    admin
      .from("cr_transfers")
      .select("amount")
      .eq("cr_staff_id", crId)
      .eq("status", "approved"),
    admin
      .from("registrations")
      .select("amount")
      .eq("collected_by_staff_id", crId)
      .eq("status", "approved"),
  ]);

  const totalSettled = (approvedTransfers ?? []).reduce(
    (sum, t) => sum + (t.amount || 0),
    0
  );
  const alreadyApprovedTotal = (approvedRegs ?? []).reduce(
    (sum, r) => sum + (r.amount || 0),
    0
  );
  const availableCredit = Math.max(0, totalSettled - alreadyApprovedTotal);

  if (reg.amount > availableCredit) {
    throw new Error("PAYMENT_NOT_SETTLED");
  }

  return crId;
}

export async function syncCrHandoverAfterApproval(
  registrationId: string,
  _adminUserId: string
): Promise<void> {
  void _adminUserId;
  const admin = createSupabaseAdminClient();
  const { data: reg } = await admin
    .from("registrations")
    .select("collected_by_staff_id")
    .eq("id", registrationId)
    .maybeSingle();

  revalidateAdminAndCrPaths(reg?.collected_by_staff_id ?? null);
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
