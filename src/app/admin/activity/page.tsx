import { requireStaffPage } from "@/lib/auth/staff";
import { getSuperAdminActivityLog } from "@/lib/admin/activity-log";
import { ActivityLogClient } from "@/components/admin/ActivityLogClient";

export const dynamic = "force-dynamic";

export default async function AdminActivityPage() {
  await requireStaffPage(["super_admin"]);
  const rows = await getSuperAdminActivityLog(500);

  return <ActivityLogClient rows={rows} />;
}
