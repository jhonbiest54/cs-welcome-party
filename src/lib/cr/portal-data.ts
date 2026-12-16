import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { resolveEffectivePayMethod } from "@/lib/format/transfer-notes";
import type { Database } from "@/types/database";

type RegRow = Pick<
  Database["public"]["Tables"]["registrations"]["Row"],
  "id" | "reg_id" | "full_name" | "phone" | "cnic" | "pay_method" | "amount" | "status" | "created_at"
>;

type TransferRow = Database["public"]["Tables"]["cr_transfers"]["Row"];

/**
 * Maps raw CR/GR registrations and settlement transfers into UI DTOs with
 * batched receipt signed URLs and O(1) pass metadata lookup.
 * Pure read/transform helper — never alters balances, statuses, or amounts.
 */
export async function buildCrEntriesAndTransfers(params: {
  recentEntries: RegRow[];
  transfers: TransferRow[];
  crPassesEnabled: boolean;
}) {
  const admin = createSupabaseAdminClient();
  const { recentEntries, transfers, crPassesEnabled } = params;

  const approvedIds = recentEntries
    .filter((e) => e.status === "approved")
    .map((e) => e.id);

  // Batch all receipt paths across transfers into a single storage HTTP call
  const receiptPaths = Array.from(
    new Set(
      transfers
        .flatMap((t) => [t.receipt_path, t.admin_receipt_path])
        .filter((p): p is string => Boolean(p))
    )
  );

  const [passRowsRes, signedReceiptsRes] = await Promise.all([
    approvedIds.length > 0
      ? admin
          .from("passes")
          .select("registration_id, card_path, checked_in, revoked")
          .in("registration_id", approvedIds)
      : Promise.resolve({ data: null }),
    receiptPaths.length > 0
      ? admin.storage.from("receipts").createSignedUrls(receiptPaths, 300)
      : Promise.resolve({ data: null }),
  ]);

  const receiptUrlMap = new Map<string, string>();
  for (const item of signedReceiptsRes.data ?? []) {
    if (item.path && item.signedUrl) {
      receiptUrlMap.set(item.path, item.signedUrl);
    }
  }

  const passUrlMap = new Map<string, { url: string | null; checkedIn: boolean }>();
  const passRows = passRowsRes.data ?? [];
  if (passRows.length > 0) {
    const activePassRows = passRows.filter((p) => !p.revoked);
    const pathsToSign = crPassesEnabled
      ? activePassRows
          .map((p) => p.card_path)
          .filter((p): p is string => Boolean(p))
      : [];

    const signedByPath = new Map<string, string>();
    if (pathsToSign.length > 0) {
      const { data: batchSigned } = await admin.storage
        .from("cards")
        .createSignedUrls(pathsToSign, 300);
      for (const item of batchSigned ?? []) {
        if (item.path && item.signedUrl) {
          signedByPath.set(item.path, item.signedUrl);
        }
      }
    }

    for (const p of activePassRows) {
      passUrlMap.set(p.registration_id, {
        url: p.card_path ? signedByPath.get(p.card_path) ?? null : null,
        checkedIn: Boolean(p.checked_in),
      });
    }
  }

  const entries = recentEntries.map((e) => {
    const passMeta = passUrlMap.get(e.id);
    return {
      id: e.id,
      regId: e.reg_id,
      fullName: e.full_name,
      phone: e.phone,
      cnic: e.cnic,
      payMethod: e.pay_method,
      amount: e.amount,
      status: e.status,
      createdAt: e.created_at,
      passDownloadUrl: passMeta?.url ?? null,
      checkedIn: passMeta?.checkedIn ?? false,
    };
  });

  const transferItems = transfers.map((t) => ({
    id: t.id,
    amount: t.amount,
    transferMethod: resolveEffectivePayMethod(t.transfer_method, t.notes),
    trxId: t.trx_id,
    notes: t.notes,
    status: t.status,
    adminNotes: t.admin_notes,
    createdAt: t.created_at,
    reviewedAt: t.reviewed_at,
    receiptUrl: t.receipt_path ? (receiptUrlMap.get(t.receipt_path) ?? null) : null,
    adminReceiptUrl: t.admin_receipt_path
      ? (receiptUrlMap.get(t.admin_receipt_path) ?? null)
      : null,
  }));

  return { entries, transfers: transferItems };
}

export async function getCrHandedOverRegistrationIds(
  crStaffId: string,
  approvedIds: string[]
): Promise<string[]> {
  if (approvedIds.length === 0) return [];
  const admin = createSupabaseAdminClient();
  const { data: latestLog } = await admin
    .from("audit_log")
    .select("action, meta")
    .eq("target_id", crStaffId)
    .in("action", ["CR_PASSES_HANDED_OVER", "CR_PASSES_HANDOVER_UNDONE"])
    .order("at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!latestLog || latestLog.action !== "CR_PASSES_HANDED_OVER") return [];
  const meta = (latestLog.meta ?? {}) as Record<string, unknown>;
  const approvedSet = new Set(approvedIds);

  if (Array.isArray(meta.registrationIds)) {
    return meta.registrationIds.filter(
      (id): id is string => typeof id === "string" && approvedSet.has(id)
    );
  }
  if (typeof meta.passCount === "number" && meta.passCount > 0) {
    return approvedIds;
  }
  return [];
}
