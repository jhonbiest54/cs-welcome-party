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
  ids: z.array(z.string().uuid()).min(1).max(10),
});

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide 1 to 10 valid registration IDs per batch." },
      { status: 400 }
    );
  }

  const succeeded: string[] = [];
  const skippedMissingPhoto: string[] = [];
  const failed: Array<{ id: string; error: string }> = [];

  for (const id of parsed.data.ids) {
    try {
      await assertCrPaymentSettledForApproval(id);
      await issueOrRegeneratePassForRegistration({
        registrationId: id,
        adminUserId: auth.userId,
      });
      await syncCrHandoverAfterApproval(id, auth.userId);
      succeeded.push(id);
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      if (code === "MISSING_PHOTO") {
        skippedMissingPhoto.push(id);
      } else if (code === "NOT_FOUND") {
        failed.push({ id, error: "Registration not found" });
      } else if (code.startsWith("CR_") || code.includes("SETTLE")) {
        failed.push({ id, error: "CR settlement required before approval" });
      } else {
        failed.push({ id, error: "Could not approve registration" });
      }
    }
  }

  await writeAuditLog({
    staffId: auth.userId,
    action: "BATCH_APPROVE",
    meta: {
      requested: parsed.data.ids.length,
      succeededCount: succeeded.length,
      skippedMissingPhotoCount: skippedMissingPhoto.length,
      failedCount: failed.length,
    },
  });

  if (succeeded.length > 0) {
    void sendPushToRegistrations(succeeded, {
      title: "Registration Approved!",
      body: "Your AWKUM CS Party registration has been verified and approved.",
      url: "/status",
      tag: "reg-batch-approved",
    }).catch(() => {});
  }

  return NextResponse.json({
    ok: true,
    succeeded,
    skippedMissingPhoto,
    failed,
  });
}
