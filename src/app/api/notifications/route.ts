import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getNotificationsFeedForUser } from "@/lib/notifications/service";

const notificationActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("mark_all_read"),
  }),
  z.object({
    action: z.literal("seen_announcement"),
    announcementId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("ack_announcement"),
    announcementId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("toggle_pin"),
    announcementId: z.string().uuid(),
    pinned: z.boolean(),
  }),
  z.object({
    action: z.literal("seen_direct_messages"),
    messageIds: z.array(z.string().trim().min(1).max(60)).min(1).max(30),
  }),
]);

export async function GET() {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr", "admin", "super_admin"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const supabase = await createSupabaseServerClient();
  const { data: userRes } = await supabase.auth.getUser();
  const meta =
    (userRes.user?.user_metadata as Record<string, unknown> | undefined) ?? {};
  const lastReadAtMs =
    typeof meta.notifications_last_read_at === "number"
      ? meta.notifications_last_read_at
      : 0;
  const notificationsSinceMs =
    typeof meta.notifications_since_ms === "number"
      ? meta.notifications_since_ms
      : undefined;
  const parsedProfileCreatedMs = Date.parse(session.profile.created_at);
  const profileCreatedAtMs = Number.isFinite(parsedProfileCreatedMs)
    ? parsedProfileCreatedMs
    : undefined;

  const feed = await getNotificationsFeedForUser({
    userId: session.userId,
    role: session.profile.role,
    lastReadAtMs,
    notificationsSinceMs,
    profileCreatedAtMs,
  });

  return NextResponse.json({
    ok: true,
    ...feed,
  });
}

export async function POST(request: NextRequest) {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr", "admin", "super_admin"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = notificationActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();

  if (parsed.data.action === "seen_announcement") {
    const { data: existing } = await admin
      .from("audit_log")
      .select("id")
      .in("action", ["CR_ANNOUNCEMENT_SEEN", "CR_ANNOUNCEMENT_ACK"])
      .eq("staff_id", session.userId)
      .eq("target_id", parsed.data.announcementId)
      .limit(1);

    if (!existing || existing.length === 0) {
      await admin.from("audit_log").insert({
        staff_id: session.userId,
        action: "CR_ANNOUNCEMENT_SEEN",
        target_id: parsed.data.announcementId,
        meta: { seenAt: new Date().toISOString() },
      });
    }

    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "toggle_pin") {
    await admin.from("audit_log").insert({
      staff_id: session.userId,
      action: "CR_NOTIFICATION_PIN",
      target_id: parsed.data.announcementId,
      meta: { pinned: parsed.data.pinned },
    });
    return NextResponse.json({ ok: true, pinned: parsed.data.pinned });
  }

  if (parsed.data.action === "ack_announcement") {
    const { data: existing } = await admin
      .from("audit_log")
      .select("id")
      .eq("action", "CR_ANNOUNCEMENT_ACK")
      .eq("staff_id", session.userId)
      .eq("target_id", parsed.data.announcementId)
      .limit(1);

    if (!existing || existing.length === 0) {
      await admin.from("audit_log").insert({
        staff_id: session.userId,
        action: "CR_ANNOUNCEMENT_ACK",
        target_id: parsed.data.announcementId,
        meta: { acknowledgedAt: new Date().toISOString() },
      });
    }

    return NextResponse.json({ ok: true });
  }

  if (parsed.data.action === "seen_direct_messages") {
    const normalizedIds = Array.from(
      new Set(
        parsed.data.messageIds
          .map((raw) => (raw.startsWith("audit-") ? raw.slice(6) : raw).trim())
          .filter((id) => id.length > 0)
      )
    );

    if (normalizedIds.length > 0) {
      const { data: existingSeen } = await admin
        .from("audit_log")
        .select("meta")
        .eq("action", "CR_DIRECT_MESSAGE_SEEN")
        .eq("staff_id", session.userId)
        .limit(200);

      const alreadySeen = new Set<string>();
      for (const row of existingSeen ?? []) {
        const meta = (row.meta as Record<string, unknown> | null) ?? {};
        const dmId =
          typeof meta.dmAuditId === "string"
            ? meta.dmAuditId
            : typeof meta.dmAuditId === "number"
              ? String(meta.dmAuditId)
              : "";
        if (dmId) alreadySeen.add(dmId);
      }

      const seenAt = new Date().toISOString();
      const inserts = normalizedIds
        .filter((id) => !alreadySeen.has(id))
        .map((dmAuditId) => ({
          staff_id: session.userId,
          action: "CR_DIRECT_MESSAGE_SEEN",
          target_id: session.userId,
          meta: { dmAuditId, seenAt },
        }));

      if (inserts.length > 0) {
        await admin.from("audit_log").insert(inserts);
      }
    }

    return NextResponse.json({ ok: true });
  }

  // mark_all_read
  const nowMs = Date.now();
  const { data: userLookup } = await admin.auth.admin.getUserById(session.userId);
  const existingMeta =
    (userLookup.user?.user_metadata as Record<string, unknown> | undefined) ?? {};

  await admin.auth.admin.updateUserById(session.userId, {
    user_metadata: {
      ...existingMeta,
      notifications_last_read_at: nowMs,
    },
  });

  return NextResponse.json({ ok: true, lastReadAtMs: nowMs });
}
