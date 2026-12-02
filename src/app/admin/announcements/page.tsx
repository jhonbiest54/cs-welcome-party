import { requireStaffPage } from "@/lib/auth/staff";
import { listActiveAnnouncements } from "@/lib/notifications/service";
import { AnnouncementsManagerClient } from "@/components/admin/AnnouncementsManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminAnnouncementsPage() {
  await requireStaffPage(["admin", "super_admin"]);
  const announcements = await listActiveAnnouncements();

  return (
    <AnnouncementsManagerClient initialAnnouncements={announcements} />
  );
}
