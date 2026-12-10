import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import {
  assertCrPaymentSettledForApproval,
  syncCrHandoverAfterApproval,
} from "@/lib/admin/sync-cr-handover";
import { issueOrRegeneratePassForRegistration } from "@/lib/pass/renderer";
import { sendPushToRegistrations } from "@/lib/notifications/web-push";

const schema = z.object({
  id: z.string().uuid("Invalid registration ID"),
});

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid registration ID is required." },
      { status: 400 }
    );
  }

  try {
    await assertCrPaymentSettledForApproval(parsed.data.id);

    const result = await issueOrRegeneratePassForRegistration({
      registrationId: parsed.data.id,
      adminUserId: auth.userId,
    });

    await syncCrHandoverAfterApproval(parsed.data.id, auth.userId);

    await writeAuditLog({
      staffId: auth.userId,
      action: "APPROVE_REGISTRATION",
      targetId: parsed.data.id,
      meta: { regId: result.regId, cardPath: result.cardPath },
    });

    void sendPushToRegistrations([parsed.data.id], {
      title: "Registration Approved!",
      body: `Your registration (${result.regId}) is verified and approved. Check Status for updates.`,
      url: `/status?regId=${encodeURIComponent(result.regId)}`,
      tag: `reg-approved-${result.regId}`,
    }).catch(() => {});

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "APPROVAL_FAILED";
    if (msg === "PAYMENT_NOT_SETTLED") {
      return NextResponse.json(
        {
          error:
            "Cannot approve student until the CR's payment settlement is submitted and approved.",
        },
        { status: 409 }
      );
    }
    if (msg === "MISSING_PHOTO") {
      return NextResponse.json(
        { error: "Cannot approve registration without a portrait photo." },
        { status: 400 }
      );
    }
    if (msg === "REGISTRATION_NOT_FOUND") {
      return NextResponse.json(
        { error: "Registration not found." },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { error: "Failed to approve registration and generate pass." },
      { status: 500 }
    );
  }
}
