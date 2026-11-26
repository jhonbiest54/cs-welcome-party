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
  const params = await searchParams;
  const admin = createSupabaseAdminClient();

  const [{ data: regs }, { data: crStaff }] = await Promise.all([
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
  ]);

  const crMap = new Map((crStaff ?? []).map((c) => [c.user_id, c.full_name]));

  const items: RegistrationListItem[] = (regs ?? []).map((r) => ({
    ...r,
    collector_name: r.collected_by_staff_id
      ? crMap.get(r.collected_by_staff_id) ?? null
      : null,
  }));

  return (
    <RegistrationsManager
      items={items}
      initialStatus={params.status || "all"}
      crCollectors={crStaff ?? []}
    />
  );
}
