import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { listActiveAnnouncements } from "@/lib/notifications/service";
import { AnnouncementsManagerClient } from "@/components/admin/AnnouncementsManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminAnnouncementsPage() {
  await requireStaffPage(["admin", "super_admin"]);
  const admin = createSupabaseAdminClient();

  const [announcements, { count: totalCrCount }] = await Promise.all([
    listActiveAnnouncements(),
    admin
      .from("staff_profiles")
      .select("*", { count: "exact", head: true })
      .in("role", ["cr", "gr"])
      .eq("active", true),
  ]);

  return (
    <AnnouncementsManagerClient
      initialAnnouncements={announcements}
      totalCrCount={totalCrCount ?? 0}
    />
  );
}
