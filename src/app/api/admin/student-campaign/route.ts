import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/admin/auth";
import { stripRoleFromName } from "@/lib/format/author";
import {
  createStudentAnnouncement,
  deleteStudentAnnouncement,
  getRegistrationCampaign,
  listStudentAnnouncements,
  updateRegistrationCampaign,
} from "@/lib/notifications/student-portal";
import { sendPushToAllStudents } from "@/lib/notifications/web-push";

export const dynamic = "force-dynamic";

const campaignSchema = z.object({
  mode: z.literal("campaign"),
  active: z.boolean(),
  headline: z.string().trim().min(4).max(120),
  message: z.string().trim().min(8).max(600),
  deadlineText: z.string().trim().min(2).max(60),
  targetLabel: z.string().trim().min(2).max(100),
  ctaLabel: z.string().trim().min(2).max(40),
});

const announcementSchema = z.object({
  mode: z.literal("announcement"),
  title: z.string().trim().min(3).max(120),
  message: z.string().trim().min(5).max(1000),
  priority: z.enum(["normal", "urgent"]).default("normal"),
});

const deleteSchema = z.object({
  id: z.string().uuid(),
});

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const [campaign, announcements] = await Promise.all([
    getRegistrationCampaign(),
    listStudentAnnouncements(30),
  ]);
  return NextResponse.json({ ok: true, campaign, announcements });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  if (body && typeof body === "object" && (body as { mode?: string }).mode === "campaign") {
    const parsed = campaignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid campaign fields." },
        { status: 400 }
      );
    }
    const campaign = await updateRegistrationCampaign(auth.userId, {
      active: parsed.data.active,
      headline: parsed.data.headline,
      message: parsed.data.message,
      deadlineText: parsed.data.deadlineText,
      targetLabel: parsed.data.targetLabel,
      ctaLabel: parsed.data.ctaLabel,
    });
    return NextResponse.json({ ok: true, campaign });
  }

  const parsed = announcementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid student announcement." },
      { status: 400 }
    );
  }

  const announcement = await createStudentAnnouncement({
    staffId: auth.userId,
    createdByName: stripRoleFromName(auth.profile.full_name, "Administration"),
    title: parsed.data.title,
    message: parsed.data.message,
    priority: parsed.data.priority,
  });

  void sendPushToAllStudents({
    title: parsed.data.title,
    body: parsed.data.message.slice(0, 140),
    url: "/status",
    tag: `student-notice-${announcement.id}`,
  }).catch(() => {});

  return NextResponse.json({ ok: true, announcement });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid announcement ID." }, { status: 400 });
  }

  await deleteStudentAnnouncement(auth.userId, parsed.data.id);
  return NextResponse.json({ ok: true });
}
