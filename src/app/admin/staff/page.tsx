import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLatestStaffPasswordsMap } from "@/lib/security/staff-credential-vault";
import { StaffManagerClient } from "@/components/admin/StaffManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminStaffPage() {
  const profile = await requireStaffPage(["admin", "super_admin"]);
  const admin = createSupabaseAdminClient();

  const [{ data: staffList }, { data: allowlist }, crPasswords] = await Promise.all([
    admin
      .from("staff_profiles")
      .select("*")
      .order("created_at", { ascending: false }),
    profile.role === "super_admin"
      ? admin
          .from("staff_allowlist")
          .select("*")
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    profile.role === "super_admin"
      ? getLatestStaffPasswordsMap()
      : Promise.resolve({} as Record<string, string>),
  ]);

  return (
    <StaffManagerClient
      staffList={staffList ?? []}
      allowlist={allowlist ?? []}
      crPasswords={crPasswords}
      currentUserId={profile.user_id}
      isSuperAdmin={profile.role === "super_admin"}
    />
  );
}
