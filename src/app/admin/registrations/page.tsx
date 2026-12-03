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
      .select(
        "user_id, full_name, email, phone, role, assigned_program, assigned_semester, assigned_section, onboarding_status, own_registration_id, active"
      )
      .in("role", ["cr", "gr"])
      .order("full_name", { ascending: true }),
    admin
      .from("cr_transfers")
      .select("cr_staff_id, amount")
      .eq("status", "approved"),
  ]);

  const crMap = new Map(
    (crStaff ?? []).map((c) => [
      c.user_id,
      {
        fullName: c.full_name,
        role: c.role === "gr" ? ("gr" as const) : ("cr" as const),
      },
    ])
  );

  const ownRegStaffMap = new Map<string, { userId: string; role: "cr" | "gr" }>();
  for (const c of crStaff ?? []) {
    if (c.own_registration_id) {
      ownRegStaffMap.set(c.own_registration_id, {
        userId: c.user_id,
        role: c.role === "gr" ? "gr" : "cr",
      });
    }
  }

  const handedOverByCr = new Map<string, number>();
  for (const h of handovers ?? []) {
    handedOverByCr.set(
      h.cr_staff_id,
      (handedOverByCr.get(h.cr_staff_id) ?? 0) + (h.amount || 0)
    );
  }
  const approvedByCr = new Map<string, number>();
  const collectedCountByCr = new Map<string, number>();
  for (const r of regs ?? []) {
    if (r.collected_by_staff_id && r.status !== "rejected") {
      collectedCountByCr.set(
        r.collected_by_staff_id,
        (collectedCountByCr.get(r.collected_by_staff_id) ?? 0) + 1
      );
    }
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
    const collectorMeta = r.collected_by_staff_id
      ? crMap.get(r.collected_by_staff_id)
      : undefined;
    const ownMeta = ownRegStaffMap.get(r.id);
    return {
      ...r,
      collector_name: collectorMeta?.fullName ?? null,
      collector_role: collectorMeta?.role ?? null,
      own_staff_role: ownMeta?.role ?? null,
      payment_verified,
    };
  });

  const regById = new Map((regs ?? []).map((r) => [r.id, r]));
  const crDirectory = (crStaff ?? []).map((c) => {
    const ownReg = c.own_registration_id ? regById.get(c.own_registration_id) : undefined;
    return {
      user_id: c.user_id,
      full_name: c.full_name,
      email: c.email,
      phone: c.phone,
      role: c.role === "gr" ? ("gr" as const) : ("cr" as const),
      assigned_program: c.assigned_program,
      assigned_semester: c.assigned_semester,
      assigned_section: c.assigned_section,
      onboarding_status: c.onboarding_status,
      active: c.active,
      own_registration_id: c.own_registration_id,
      own_reg_id_code: ownReg?.reg_id ?? null,
      own_reg_status: ownReg?.status ?? null,
      collected_count: collectedCountByCr.get(c.user_id) ?? 0,
    };
  });

  return (
    <RegistrationsManager
      items={items}
      initialStatus={params.status || "all"}
      crCollectors={(crStaff ?? []).map((c) => ({
        user_id: c.user_id,
        full_name: c.full_name,
        role: c.role === "gr" ? ("gr" as const) : ("cr" as const),
      }))}
      crDirectory={crDirectory}
    />
  );
}
