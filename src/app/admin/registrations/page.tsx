import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  RegistrationsManager,
  type RegistrationListItem,
} from "@/components/admin/RegistrationsManager";

export const dynamic = "force-dynamic";

export default async function AdminRegistrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await requireStaffPage(["admin", "super_admin"]);
  const params = await searchParams;
  const admin = createSupabaseAdminClient();

  const [{ data: regs }, { data: crStaff }, { data: handovers }] = await Promise.all([
    admin
      .from("registrations")
      .select(
        "id, reg_id, full_name, phone, program, semester, section, pay_method, trx_id, amount, photo_path, duplicate_warning, status, collected_by_staff_id, created_at"
      )
      .order("created_at", { ascending: false }),
    admin
      .from("staff_profiles")
      .select("user_id, full_name")
      .in("role", ["cr", "gr"])
      .order("full_name", { ascending: true }),
    admin
      .from("cr_transfers")
      .select("cr_staff_id, amount")
      .eq("status", "approved"),
  ]);

  const crMap = new Map((crStaff ?? []).map((c) => [c.user_id, c.full_name]));

  const handedOverByCr = new Map<string, number>();
  for (const h of handovers ?? []) {
    handedOverByCr.set(
      h.cr_staff_id,
      (handedOverByCr.get(h.cr_staff_id) ?? 0) + (h.amount || 0)
    );
  }
  const approvedByCr = new Map<string, number>();
  for (const r of regs ?? []) {
    if (r.collected_by_staff_id && r.status === "approved") {
      approvedByCr.set(
        r.collected_by_staff_id,
        (approvedByCr.get(r.collected_by_staff_id) ?? 0) + (r.amount || 0)
      );
    }
  }
  const availableCreditByCr = new Map<string, number>();
  for (const [crId, total] of handedOverByCr.entries()) {
    availableCreditByCr.set(
      crId,
      Math.max(0, total - (approvedByCr.get(crId) ?? 0))
    );
  }

  const items: RegistrationListItem[] = (regs ?? []).map((r) => {
    const isCr = Boolean(r.collected_by_staff_id);
    const credit = r.collected_by_staff_id
      ? (availableCreditByCr.get(r.collected_by_staff_id) ?? 0)
      : 0;
    const payment_verified = !isCr || r.status === "approved" || credit >= r.amount;
    return {
      ...r,
      collector_name: r.collected_by_staff_id
        ? crMap.get(r.collected_by_staff_id) ?? null
        : null,
      payment_verified,
    };
  });

  return (
    <RegistrationsManager
      items={items}
      initialStatus={params.status || "all"}
      crCollectors={crStaff ?? []}
    />
  );
}
