import { NextResponse } from "next/server";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getCrStats } from "@/lib/cr/stats";
import { getCrOwnFeeStates } from "@/lib/cr/own-fee";
import {
  buildCrEntriesAndTransfers,
  getCrHandedOverRegistrationIds,
} from "@/lib/cr/portal-data";
import { processOverduePendingPaymentNotifications } from "@/lib/notifications/payment-reminders";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  await processOverduePendingPaymentNotifications({ staffUserId: session.userId }).catch(
    () => undefined
  );
  const [
    { data: settings },
    stats,
    { data: recentEntries },
    { data: transfers },
    ownFeeMap,
  ] = await Promise.all([
    admin
      .from("event_settings")
      .select("fee_amount, registration_open, cash_submissions_open, cr_passes_enabled")
      .eq("id", 1)
      .maybeSingle(),
    getCrStats(session.userId),
    admin
      .from("registrations")
      .select("id, reg_id, full_name, phone, cnic, pay_method, amount, status, created_at")
      .eq("collected_by_staff_id", session.userId)
      .order("created_at", { ascending: false }),
    admin
      .from("cr_transfers")
      .select("*")
      .eq("cr_staff_id", session.userId)
      .order("created_at", { ascending: false })
      .limit(100),
    getCrOwnFeeStates([session.userId]),
  ]);

  const { entries, transfers: transferItems } = await buildCrEntriesAndTransfers({
    recentEntries: recentEntries ?? [],
    transfers: transfers ?? [],
    crPassesEnabled: Boolean(settings?.cr_passes_enabled),
  });

  const approvedIds = entries
    .filter((e) => e.status === "approved")
    .map((e) => e.id);
  const handedOverRegistrationIds = await getCrHandedOverRegistrationIds(
    session.userId,
    approvedIds
  );

  const ownFeeState = ownFeeMap[session.userId] ?? {
    status: "due" as const,
    ownRegistrationId: session.profile.own_registration_id ?? null,
  };

  return NextResponse.json(
    {
      ok: true,
      count: stats.count,
      totalCash: stats.totalCash,
      cashOpen:
        (settings?.registration_open ?? true) &&
        (settings?.cash_submissions_open ?? true),
      crPassesEnabled: settings?.cr_passes_enabled ?? false,
      ownFeeStatus: ownFeeState.status,
      ownRegistrationId: ownFeeState.ownRegistrationId,
      entries,
      transfers: transferItems,
      handedOverRegistrationIds,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
