import { requireStaffPage } from "@/lib/auth/staff";
import { listActiveAnnouncements } from "@/lib/notifications/service";
import {
  getRegistrationCampaign,
  listStudentAnnouncements,
  listStudentFeedback,
} from "@/lib/notifications/student-portal";
import { AnnouncementsHubClient } from "@/components/admin/AnnouncementsHubClient";

export const dynamic = "force-dynamic";

export default async function AdminAnnouncementsPage() {
  await requireStaffPage(["admin", "super_admin"]);
  const [announcements, campaign, studentAnnouncements, feedback] =
    await Promise.all([
      listActiveAnnouncements(),
      getRegistrationCampaign(),
      listStudentAnnouncements(30),
      listStudentFeedback(120),
    ]);

  return (
    <AnnouncementsHubClient
      initialAnnouncements={announcements}
      initialCampaign={campaign}
      initialStudentAnnouncements={studentAnnouncements}
      initialFeedback={feedback}
    />
  );
}
