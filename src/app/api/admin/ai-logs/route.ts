import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import {
  getAiBotNudgesEnabled,
  listCrGrChatArchive,
  setAiBotNudgesEnabled,
} from "@/lib/admin/ai-chat-archive";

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

  const [archive, nudgesEnabled] = await Promise.all([
    listCrGrChatArchive(300),
    getAiBotNudgesEnabled(),
  ]);
  return NextResponse.json(
    { ok: true, ...archive, nudgesEnabled },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

const toggleSchema = z.object({
  nudgesEnabled: z.boolean(),
});

export async function PATCH(request: NextRequest) {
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

  const body = await request.json().catch(() => null);
  const parsed = toggleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid toggle payload." },
      { status: 400 }
    );
  }

  const nudgesEnabled = await setAiBotNudgesEnabled(
    parsed.data.nudgesEnabled,
    session.userId
  );

  return NextResponse.json(
    { ok: true, nudgesEnabled },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
