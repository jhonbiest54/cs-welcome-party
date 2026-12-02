import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLatestStaffPasswordsMap } from "@/lib/security/staff-credential-vault";
import { getCrOwnFeeStates } from "@/lib/cr/own-fee";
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

  const crIds = (staffList ?? [])
    .filter((s) => s.role === "cr" || s.role === "gr")
    .map((s) => s.user_id);
  const ownFeeStates = await getCrOwnFeeStates(crIds);

  return (
    <StaffManagerClient
      staffList={staffList ?? []}
      allowlist={allowlist ?? []}
      crPasswords={crPasswords}
      ownFeeStates={ownFeeStates}
      currentUserId={profile.user_id}
      isSuperAdmin={profile.role === "super_admin"}
    />
  );
}
