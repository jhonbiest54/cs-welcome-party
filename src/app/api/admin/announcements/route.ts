import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import {
  listActiveAnnouncements,
  formatDisplayAuthor,
} from "@/lib/notifications/service";

const createAnnouncementSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(120),
  message: z.string().trim().min(5, "Message must be at least 5 characters").max(1000),
  priority: z.enum(["normal", "urgent"]).default("normal"),
});

const deleteAnnouncementSchema = z.object({
  id: z.string().uuid(),
});

const pinAnnouncementSchema = z.object({
  id: z.string().uuid(),
  pinned: z.boolean(),
});

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const items = await listActiveAnnouncements();
  return NextResponse.json({ ok: true, announcements: items });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = createAnnouncementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid announcement." },
      { status: 400 }
    );
  }

  const announcementId = crypto.randomUUID();
  await writeAuditLog({
    staffId: auth.userId,
    action: "CR_ANNOUNCEMENT",
    targetId: announcementId,
    meta: {
      title: parsed.data.title,
      message: parsed.data.message,
      priority: parsed.data.priority,
      createdByName: formatDisplayAuthor(auth.profile.full_name),
    },
  });

  revalidatePath("/admin/announcements");
  revalidatePath("/cr");
  return NextResponse.json(
    {
      ok: true,
      announcement: {
        id: announcementId,
        title: parsed.data.title,
        message: parsed.data.message,
        priority: parsed.data.priority,
        createdByName: formatDisplayAuthor(auth.profile.full_name),
        createdAt: new Date().toISOString(),
        ackCount: 0,
      },
    },
    { status: 201 }
  );
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = deleteAnnouncementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid announcement ID." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  await admin.from("audit_log").insert({
    staff_id: auth.userId,
    action: "CR_ANNOUNCEMENT_DELETED",
    target_id: parsed.data.id,
    meta: { deletedByName: auth.profile.full_name },
  });

  revalidatePath("/admin/announcements");
  revalidatePath("/cr");
  return NextResponse.json({ ok: true });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = pinAnnouncementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid pin request." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  await admin.from("audit_log").insert({
    staff_id: auth.userId,
    action: "CR_ANNOUNCEMENT_PINNED",
    target_id: parsed.data.id,
    meta: {
      pinned: parsed.data.pinned,
      updatedByName: formatDisplayAuthor(auth.profile.full_name),
    },
  });

  revalidatePath("/admin/announcements");
  revalidatePath("/cr");
  return NextResponse.json({
    ok: true,
    id: parsed.data.id,
    pinned: parsed.data.pinned,
  });
}
