import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const PAYMENT_DELAY_THRESHOLD_HOURS = 2;
export const PAYMENT_DELAY_THRESHOLD_MS =
  PAYMENT_DELAY_THRESHOLD_HOURS * 60 * 60 * 1000;

export const AUDIT_PAYMENT_CONFIRMED = "PAYMENT_SUBMISSION_CONFIRMED";
export const AUDIT_PAYMENT_DELAY = "PAYMENT_VERIFICATION_DELAY_REMINDER";

export type PaymentSubmissionType = "transfer" | "own_fee" | "cash_entry";

/**
 * Records an instant in-app confirmation notification when any payment or cash
 * submission enters the verification queue.
 */
export async function recordInstantPaymentConfirmation(params: {
  staffUserId: string;
  targetId: string;
  submissionType: PaymentSubmissionType;
  amount: number;
  method: "cash" | "easypaisa" | "jazzcash" | "bank";
  submittedAt: string;
  studentName?: string;
  regId?: string;
  isOwnFee?: boolean;
}): Promise<void> {
  const admin = createSupabaseAdminClient();
  const methodLabel =
    params.method === "cash"
      ? "Cash"
      : params.method === "jazzcash"
        ? "JazzCash"
        : params.method === "easypaisa"
          ? "Easypaisa"
          : "Bank Transfer";

  const subject =
    params.submissionType === "cash_entry" && params.studentName
      ? `Cash entry for ${params.studentName}${params.regId ? ` (${params.regId})` : ""}`
      : `Payment request (${params.amount.toLocaleString()} PKR · ${methodLabel})`;

  await admin.from("audit_log").insert({
    staff_id: params.staffUserId,
    action: AUDIT_PAYMENT_CONFIRMED,
    target_id: params.targetId,
    meta: {
      submissionType: params.submissionType,
      amount: params.amount,
      method: params.method,
      submittedAt: params.submittedAt,
      studentName: params.studentName ?? null,
      regId: params.regId ?? null,
      isOwnFee: Boolean(params.isOwnFee),
      title: "Payment Request Received",
      body: `${subject} has been received. Please wait while your request is being verified.`,
    },
  });
}

interface OverdueCandidate {
  targetId: string;
  staffUserId: string;
  submissionType: "transfer" | "own_fee";
  amount: number;
  method: string;
  submittedAt: string;
  isOwnFee: boolean;
}

/**
 * Scans pending payment/cash submissions whose `submittedAt` (`created_at`) is
 * at least 2 hours old and still `status = 'pending'`.
 *
 * - If Admin already verified (`approved`) or rejected before 2 hours pass, it is
 *   no longer `pending` so no reminder is emitted.
 * - Strictly idempotent: checks existing `PAYMENT_VERIFICATION_DELAY_REMINDER`
 *   entries and tolerates unique-index collisions so each submission receives
 *   the delay apology at most once.
 */
export async function processOverduePendingPaymentNotifications(options?: {
  staffUserId?: string;
}): Promise<{ sentCount: number }> {
  const admin = createSupabaseAdminClient();
  const cutoffIso = new Date(Date.now() - PAYMENT_DELAY_THRESHOLD_MS).toISOString();

  let transferQuery = admin
    .from("cr_transfers")
    .select("id, cr_staff_id, amount, transfer_method, created_at, notes")
    .eq("status", "pending")
    .lte("created_at", cutoffIso)
    .order("created_at", { ascending: true })
    .limit(200);

  let ownFeeProfileQuery = admin
    .from("staff_profiles")
    .select("user_id, own_registration_id")
    .eq("onboarding_status", "fee_submitted")
    .not("own_registration_id", "is", null)
    .limit(200);

  if (options?.staffUserId) {
    transferQuery = transferQuery.eq("cr_staff_id", options.staffUserId);
    ownFeeProfileQuery = ownFeeProfileQuery.eq("user_id", options.staffUserId);
  }

  const [{ data: pendingTransfers }, { data: feeProfiles }] = await Promise.all([
    transferQuery,
    ownFeeProfileQuery,
  ]);

  const candidates: OverdueCandidate[] = [];

  for (const t of pendingTransfers ?? []) {
    candidates.push({
      targetId: t.id,
      staffUserId: t.cr_staff_id,
      submissionType: "transfer",
      amount: t.amount,
      method: t.transfer_method,
      submittedAt: t.created_at,
      isOwnFee: Boolean(t.notes?.includes("[CR_OWN_FEE]")),
    });
  }

  const ownRegIds = (feeProfiles ?? [])
    .map((p) => p.own_registration_id)
    .filter((id): id is string => Boolean(id));

  if (ownRegIds.length > 0) {
    const ownerByRegId = new Map<string, string>();
    for (const p of feeProfiles ?? []) {
      if (p.own_registration_id) {
        ownerByRegId.set(p.own_registration_id, p.user_id);
      }
    }

    const { data: overdueOwnRegs } = await admin
      .from("registrations")
      .select("id, amount, pay_method, created_at")
      .in("id", ownRegIds)
      .eq("status", "pending")
      .lte("created_at", cutoffIso);

    for (const r of overdueOwnRegs ?? []) {
      const ownerId = ownerByRegId.get(r.id);
      if (!ownerId) continue;
      candidates.push({
        targetId: r.id,
        staffUserId: ownerId,
        submissionType: "own_fee",
        amount: r.amount,
        method: r.pay_method,
        submittedAt: r.created_at,
        isOwnFee: true,
      });
    }
  }

  if (candidates.length === 0) {
    return { sentCount: 0 };
  }

  const targetIds = candidates.map((c) => c.targetId);
  const { data: alreadySent } = await admin
    .from("audit_log")
    .select("target_id")
    .eq("action", AUDIT_PAYMENT_DELAY)
    .in("target_id", targetIds);

  const sentSet = new Set(
    (alreadySent ?? [])
      .map((r) => r.target_id)
      .filter((id): id is string => Boolean(id))
  );

  const dueNow = candidates.filter((c) => !sentSet.has(c.targetId));
  if (dueNow.length === 0) {
    return { sentCount: 0 };
  }

  let sentCount = 0;
  for (const item of dueNow) {
    const methodLabel =
      item.method === "cash"
        ? "Cash"
        : item.method === "jazzcash"
          ? "JazzCash"
          : item.method === "easypaisa"
            ? "Easypaisa"
            : "Bank Transfer";

    const { error } = await admin.from("audit_log").insert({
      staff_id: item.staffUserId,
      action: AUDIT_PAYMENT_DELAY,
      target_id: item.targetId,
      meta: {
        submissionType: item.submissionType,
        amount: item.amount,
        method: item.method,
        submittedAt: item.submittedAt,
        isOwnFee: item.isOwnFee,
        title: "Verification In Queue · Apology for Delay",
        body: `Thank you for your patience — we apologize for the delay. Your payment verification (${item.amount.toLocaleString()} PKR · ${methodLabel}) is still in queue and will be completed shortly.`,
      },
    });

    // Ignore 23505 unique collision if concurrent poll/cron inserted simultaneously
    if (!error) {
      sentCount += 1;
    }
  }

  return { sentCount };
}
