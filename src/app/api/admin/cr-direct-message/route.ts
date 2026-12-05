import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { stripRoleFromName } from "@/lib/format/author";

const directMessageSchema = z.object({
  crStaffId: z.string().uuid("Invalid CR/GR account ID."),
  title: z.string().trim().max(120, "Title must be 120 characters or fewer.").optional(),
  message: z
    .string()
    .trim()
    .min(3, "Enter a message of at least 3 characters.")
    .max(1000, "Message must be 1,000 characters or fewer."),
  priority: z.enum(["normal", "urgent"]).default("normal"),
});

/**
 * Sends a targeted private direct message from Admin/Super Admin to a single CR or GR.
 * Intentionally has NO cooldown — completely separate from the 6-hour due-payment bell.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = directMessageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid direct message payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: targetProfile } = await admin
    .from("staff_profiles")
    .select("user_id, full_name, role, active")
    .eq("user_id", parsed.data.crStaffId)
    .in("role", ["cr", "gr"])
    .maybeSingle();

  if (!targetProfile) {
    return NextResponse.json(
      { error: "Target CR/GR account was not found." },
      { status: 404 }
    );
  }

  const finalTitle =
    parsed.data.title && parsed.data.title.length > 0
      ? parsed.data.title
      : "Direct Notice from Admin";
  const senderName = stripRoleFromName(auth.profile.full_name, "Administration");

  const { count: existingCount } = await admin
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("action", "CR_DIRECT_MESSAGE")
    .eq("target_id", targetProfile.user_id);

  const messageNumber = (existingCount ?? 0) + 1;
  const sentAt = new Date().toISOString();

  await writeAuditLog({
    staffId: auth.userId,
    action: "CR_DIRECT_MESSAGE",
    targetId: targetProfile.user_id,
    meta: {
      targetUserId: targetProfile.user_id,
      targetName: targetProfile.full_name,
      targetRole: targetProfile.role,
      senderName,
      messageNumber,
      title: finalTitle,
      message: parsed.data.message,
      priority: parsed.data.priority,
    },
  });

  return NextResponse.json({
    ok: true,
    sentTo: targetProfile.full_name,
    role: targetProfile.role,
    sentMessage: {
      messageNumber,
      title: finalTitle,
      message: parsed.data.message,
      priority: parsed.data.priority,
      senderName,
      at: sentAt,
    },
  });
}
