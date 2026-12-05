import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/admin/auth";
import {
  listStudentFeedback,
  updateStudentFeedbackStatus,
} from "@/lib/notifications/student-portal";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["open", "reviewed", "resolved"]),
});

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const items = await listStudentFeedback(120);
  return NextResponse.json({ ok: true, items });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid feedback update." }, { status: 400 });
  }

  await updateStudentFeedbackStatus(
    auth.userId,
    parsed.data.id,
    parsed.data.status
  );
  return NextResponse.json({ ok: true });
}
