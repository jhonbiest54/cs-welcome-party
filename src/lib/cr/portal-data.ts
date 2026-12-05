import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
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

  const entryById = new Map(recentEntries.map((e) => [e.id, e]));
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
    await Promise.all(
      passRows.map(async (p) => {
        if (p.revoked) return;
        let signedUrl: string | null = null;
        if (p.card_path && crPassesEnabled) {
          const reg = entryById.get(p.registration_id);
          const safeName = (reg?.full_name ?? "student").replace(
            /[^a-zA-Z0-9_-]+/g,
            "_"
          );
          const { data: signed } = await admin.storage
            .from("cards")
            .createSignedUrl(p.card_path, 300, {
              download: `${safeName}-${reg?.reg_id ?? "pass"}.png`,
            });
          signedUrl = signed?.signedUrl ?? null;
        }
        passUrlMap.set(p.registration_id, {
          url: signedUrl,
          checkedIn: Boolean(p.checked_in),
        });
      })
    );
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
    transferMethod: t.transfer_method,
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
