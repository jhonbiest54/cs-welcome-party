import { NextResponse } from "next/server";
import { checkStaffSession } from "@/lib/auth/staff";
import { listCrGrChatArchive } from "@/lib/admin/ai-chat-archive";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await checkStaffSession({
    allowedRoles: ["super_admin"],
    requireAdminAal2: true,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "Super Admin access required." },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const archive = await listCrGrChatArchive(300);
  return NextResponse.json({ ok: true, ...archive });
}
