import crypto from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { AiDuplicateReceiptCheck } from "@/lib/ai/types";

export function computeBufferSha256(bytes: Uint8Array): string {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

export function normalizeTrxKey(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^#+/, "")
    .replace(
      /^(?:TRX(?:\s*(?:ID|NO\.?))?|TID|TXN(?:\s*ID)?|ID#|REF(?:\s*ID)?)\s*[:\-#]?\s*/i,
      ""
    )
    .replace(/[\s\-_/]+/g, "")
    .toUpperCase();
}

export async function findDuplicateReceiptEvidence(params: {
  sha256?: string | null;
  trxIds?: Array<string | null | undefined>;
  excludeTransferId?: string | null;
}): Promise<AiDuplicateReceiptCheck> {
  const admin = createSupabaseAdminClient();
  const normalizedTargets = Array.from(
    new Set(
      (params.trxIds ?? [])
        .map((t) => normalizeTrxKey(t))
        .filter((t) => t.length >= 4)
    )
  );

  const matches: AiDuplicateReceiptCheck["matches"] = [];
  let isDuplicateTrx = false;
  let isDuplicateImage = false;

  const [transfersRes, regsRes, hashRes] = await Promise.all([
    normalizedTargets.length > 0
      ? admin
          .from("cr_transfers")
          .select("id, cr_staff_id, amount, trx_id, status, transfer_method, created_at")
          .not("trx_id", "is", null)
          .order("created_at", { ascending: false })
          .limit(500)
      : Promise.resolve({ data: [] }),
    normalizedTargets.length > 0
      ? admin
          .from("registrations")
          .select("id, reg_id, full_name, amount, trx_id, status, pay_method, created_at")
          .not("trx_id", "is", null)
          .order("created_at", { ascending: false })
          .limit(500)
      : Promise.resolve({ data: [] }),
    params.sha256
      ? admin
          .from("audit_log")
          .select("id, at, staff_id, target_id, meta")
          .eq("action", "RECEIPT_HASH_INDEX")
          .contains("meta", { sha256: params.sha256 })
          .order("at", { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
  ]);

  const transferRows = transfersRes.data ?? [];
  const staffIds = Array.from(
    new Set(transferRows.map((t) => t.cr_staff_id).filter(Boolean))
  );
  const staffMap = new Map<string, string>();
  if (staffIds.length > 0) {
    const { data: staffList } = await admin
      .from("staff_profiles")
      .select("user_id, full_name, role")
      .in("user_id", staffIds);
    for (const s of staffList ?? []) {
      staffMap.set(s.user_id, `${s.full_name} (${s.role.toUpperCase()})`);
    }
  }

  for (const t of transferRows) {
    if (params.excludeTransferId && t.id === params.excludeTransferId) continue;
    const norm = normalizeTrxKey(t.trx_id);
    if (!norm || !normalizedTargets.includes(norm)) continue;
    isDuplicateTrx = true;
    matches.push({
      source: "cr_transfer",
      id: t.id,
      label: staffMap.get(t.cr_staff_id) ?? "CR/GR Settlement",
      amountPkr: t.amount,
      status: t.status,
      trxId: t.trx_id,
      at: t.created_at,
    });
  }

  for (const r of regsRes.data ?? []) {
    const norm = normalizeTrxKey(r.trx_id);
    if (!norm || !normalizedTargets.includes(norm)) continue;
    isDuplicateTrx = true;
    matches.push({
      source: "registration",
      id: r.id,
      label: `${r.full_name} (${r.reg_id})`,
      amountPkr: r.amount,
      status: r.status,
      trxId: r.trx_id,
      at: r.created_at,
    });
  }

  for (const h of hashRes.data ?? []) {
    if (params.excludeTransferId && h.target_id === params.excludeTransferId) {
      continue;
    }
    const meta = (h.meta ?? {}) as Record<string, unknown>;
    isDuplicateImage = true;
    matches.push({
      source: "receipt_image",
      id: String(h.target_id ?? h.id),
      label:
        typeof meta.senderLabel === "string" && meta.senderLabel
          ? meta.senderLabel
          : "Previously uploaded receipt image",
      amountPkr: typeof meta.amount === "number" ? meta.amount : 0,
      status: typeof meta.status === "string" ? meta.status : "submitted",
      trxId: typeof meta.trxId === "string" ? meta.trxId : null,
      at: h.at,
    });
  }

  return {
    isDuplicateTrx,
    isDuplicateImage,
    matches: matches.slice(0, 6),
  };
}

export async function recordReceiptSha256(params: {
  staffId: string;
  transferId: string;
  sha256: string;
  trxId?: string | null;
  amount?: number;
  senderLabel?: string;
  status?: string;
}) {
  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from("audit_log")
    .select("id")
    .eq("action", "RECEIPT_HASH_INDEX")
    .eq("target_id", params.transferId)
    .contains("meta", { sha256: params.sha256 })
    .limit(1);

  if (existing && existing.length > 0) return;

  await admin.from("audit_log").insert({
    staff_id: params.staffId,
    action: "RECEIPT_HASH_INDEX",
    target_id: params.transferId,
    meta: {
      sha256: params.sha256,
      trxId: params.trxId ?? null,
      amount: params.amount ?? 0,
      senderLabel: params.senderLabel ?? null,
      status: params.status ?? "submitted",
    },
  });
}
