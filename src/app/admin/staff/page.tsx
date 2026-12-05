import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getLatestStaffPasswordsMap } from "@/lib/security/staff-credential-vault";
import { getCrOwnFeeStates } from "@/lib/cr/own-fee";
import {
  buildLatestRequestMap,
  compareByLatestRequestDesc,
} from "@/lib/admin/sort-cr-requests";
import { StaffManagerClient } from "@/components/admin/StaffManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminStaffPage() {
  const profile = await requireStaffPage(["admin", "super_admin"]);
  const admin = createSupabaseAdminClient();

  const [{ data: staffList }, { data: allowlist }, crPasswords, { data: crTransfers }] =
    await Promise.all([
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
      admin
        .from("cr_transfers")
        .select("cr_staff_id, created_at")
        .order("created_at", { ascending: false }),
    ]);

  const latestRequestByCr = buildLatestRequestMap(crTransfers ?? []);
  const crGrSorted = [...(staffList ?? [])]
    .filter((s) => s.role === "cr" || s.role === "gr")
    .sort((a, b) =>
      compareByLatestRequestDesc(
        {
          latestRequestAt: latestRequestByCr.get(a.user_id) ?? null,
          fallbackCreatedAt: a.created_at,
          fullName: a.full_name,
        },
        {
          latestRequestAt: latestRequestByCr.get(b.user_id) ?? null,
          fallbackCreatedAt: b.created_at,
          fullName: b.full_name,
        }
      )
    );
  const nonRepStaff = (staffList ?? []).filter(
    (s) => s.role !== "cr" && s.role !== "gr"
  );
  const sortedStaffList = [...crGrSorted, ...nonRepStaff];

  const crIds = sortedStaffList
    .filter((s) => s.role === "cr" || s.role === "gr")
    .map((s) => s.user_id);
  const ownFeeStates = await getCrOwnFeeStates(crIds);

  return (
    <StaffManagerClient
      staffList={sortedStaffList}
      allowlist={allowlist ?? []}
      crPasswords={crPasswords}
      ownFeeStates={ownFeeStates}
      currentUserId={profile.user_id}
      isSuperAdmin={profile.role === "super_admin"}
    />
  );
}
