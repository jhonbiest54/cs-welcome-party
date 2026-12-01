import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { issueOrRegeneratePassForRegistration } from "@/lib/pass/renderer";

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reject"),
    id: z.string().uuid(),
    reason: z.string().trim().min(3, "Reason is required").max(400),
  }),
  z.object({
    action: z.literal("resubmit"),
    id: z.string().uuid(),
    reason: z.string().trim().min(3, "Reason is required").max(400),
  }),
  z.object({
    action: z.literal("override_fee"),
    id: z.string().uuid(),
    newAmount: z.coerce.number().int().min(0).max(50000),
    reason: z.string().trim().min(3, "Reason is required").max(400),
  }),
  z.object({
    action: z.literal("reissue_qr"),
    id: z.string().uuid(),
  }),
]);

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid action payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const data = parsed.data;

  if (data.action === "reject" || data.action === "resubmit") {
    const nextStatus = data.action === "reject" ? "rejected" : "resubmit";
    const { error } = await admin
      .from("registrations")
      .update({
        status: nextStatus,
        reject_reason: data.reason,
        verified_by: auth.userId,
        verified_at: new Date().toISOString(),
      })
      .eq("id", data.id);

    if (error) {
      return NextResponse.json(
        { error: "Failed to update registration status." },
        { status: 500 }
      );
    }

    if (nextStatus === "rejected") {
      await admin
        .from("passes")
        .update({ revoked: true })
        .eq("registration_id", data.id);
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: nextStatus === "rejected" ? "REJECT_REGISTRATION" : "REQUEST_RESUBMIT",
      targetId: data.id,
      meta: { reason: data.reason },
    });

    return NextResponse.json({ ok: true, status: nextStatus });
  }

  if (data.action === "override_fee") {
    if (auth.profile.role !== "super_admin") {
      return NextResponse.json(
        { error: "Only Super Admin can override registration fees." },
        { status: 403 }
      );
    }

    const { data: current } = await admin
      .from("registrations")
      .select("amount")
      .eq("id", data.id)
      .single();

    if (!current) {
      return NextResponse.json(
        { error: "Registration not found." },
        { status: 404 }
      );
    }

    const { error } = await admin
      .from("registrations")
      .update({ amount: data.newAmount })
      .eq("id", data.id);

    if (error) {
      return NextResponse.json(
        { error: "Failed to override fee amount." },
        { status: 500 }
      );
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: "OVERRIDE_FEE",
      targetId: data.id,
      meta: {
        previousAmount: current.amount,
        newAmount: data.newAmount,
        reason: data.reason,
      },
    });

    return NextResponse.json({ ok: true, amount: data.newAmount });
  }

  // reissue_qr
  try {
    const result = await issueOrRegeneratePassForRegistration({
      registrationId: data.id,
      adminUserId: auth.userId,
      rotateSalt: true,
    });

    await writeAuditLog({
      staffId: auth.userId,
      action: "REISSUE_QR",
      targetId: data.id,
      meta: { regId: result.regId, cardPath: result.cardPath },
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "REISSUE_FAILED";
    return NextResponse.json(
      {
        error:
          msg === "MISSING_PHOTO"
            ? "Cannot reissue pass without a portrait photo."
            : "Failed to reissue QR pass.",
      },
      { status: msg === "MISSING_PHOTO" ? 400 : 500 }
    );
  }
}
