import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { StaffManagerClient } from "@/components/admin/StaffManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminStaffPage() {
  const profile = await requireStaffPage(["super_admin"]);
  const admin = createSupabaseAdminClient();

  const [{ data: staffList }, { data: allowlist }] = await Promise.all([
    admin
      .from("staff_profiles")
      .select("*")
      .order("created_at", { ascending: false }),
    admin
      .from("staff_allowlist")
      .select("*")
      .order("created_at", { ascending: false }),
  ]);

  return (
    <StaffManagerClient
      staffList={staffList ?? []}
      allowlist={allowlist ?? []}
      currentUserId={profile.user_id}
    />
  );
}
