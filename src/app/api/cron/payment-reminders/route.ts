import { NextResponse, type NextRequest } from "next/server";
import { getServerEnv } from "@/lib/env";
import { processOverduePendingPaymentNotifications } from "@/lib/notifications/payment-reminders";

function isAuthorizedCron(request: NextRequest): boolean {
  const { CRON_SECRET } = getServerEnv();
  const authHeader = request.headers.get("authorization");
  return authHeader === `Bearer ${CRON_SECRET}`;
}

/**
 * Checks pending online/cash payment submissions older than 2 hours and
 * triggers one-time delay apology notifications for any still awaiting verification.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await processOverduePendingPaymentNotifications();
  return NextResponse.json({
    ok: true,
    checkedAt: new Date().toISOString(),
    sentCount: result.sentCount,
  });
}
