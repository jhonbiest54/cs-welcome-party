import { requireStaffPage } from "@/lib/auth/staff";
import {
  getAiBotNudgesEnabled,
  listCrGrChatArchive,
} from "@/lib/admin/ai-chat-archive";
import { AiChatArchiveClient } from "@/components/admin/AiChatArchiveClient";

export const dynamic = "force-dynamic";

export default async function AdminAiLogsPage() {
  await requireStaffPage(["super_admin"]);
  const [{ rows, stats }, nudgesEnabled] = await Promise.all([
    listCrGrChatArchive(300),
    getAiBotNudgesEnabled(),
  ]);

  return (
    <AiChatArchiveClient
      initialRows={rows}
      initialStats={stats}
      initialNudgesEnabled={nudgesEnabled}
    />
  );
}
