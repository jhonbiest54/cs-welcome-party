import { requireStaffPage } from "@/lib/auth/staff";
import { listCrGrChatArchive } from "@/lib/admin/ai-chat-archive";
import { AiChatArchiveClient } from "@/components/admin/AiChatArchiveClient";

export const dynamic = "force-dynamic";

export default async function AdminAiLogsPage() {
  await requireStaffPage(["super_admin"]);
  const { rows, stats } = await listCrGrChatArchive(300);

  return <AiChatArchiveClient initialRows={rows} initialStats={stats} />;
}
