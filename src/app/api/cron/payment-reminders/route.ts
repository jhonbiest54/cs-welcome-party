import { NextResponse, type NextRequest } from "next/server";
import { processOverduePendingPaymentNotifications } from "@/lib/notifications/payment-reminders";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";

/**
 * Checks pending online/cash payment submissions older than 2 hours and
 * triggers one-time delay apology notifications for any still awaiting verification.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await processOverduePendingPaymentNotifications();
  return NextResponse.json({
    ok: true,
    checkedAt: new Date().toISOString(),
    sentCount: result.sentCount,
  });
}
