import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { stripTrxHash } from "@/lib/validation/registration";
import { enforceRateLimit } from "@/lib/redis/ratelimit";
import { recordInstantPaymentConfirmation } from "@/lib/notifications/payment-reminders";
import {
  computeBufferSha256,
  findDuplicateReceiptEvidence,
  recordReceiptSha256,
} from "@/lib/ai/duplicate-receipt";

const VALID_RECEIPT_PATH_RE = /^online\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/i;

const createTransferSchema = z
  .object({
    amount: z.coerce.number().int().positive("Amount must be greater than 0"),
    transferMethod: z.enum(["cash", "easypaisa", "jazzcash", "bank"]),
    trxId: z.string().trim().max(40).optional().nullable(),
    receiptPath: z
      .string()
      .trim()
      .optional()
      .nullable()
      .refine((p) => !p || VALID_RECEIPT_PATH_RE.test(p), {
        message: "Invalid receipt upload reference",
      }),
    notes: z.string().trim().max(300).optional().nullable(),
    selectedRegistrationIds: z.array(z.string().uuid()).max(60).optional(),
    isOwnFee: z.boolean().optional(),
    receiptIssueFlag: z.string().trim().max(240).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.transferMethod !== "cash") {
      const clean = stripTrxHash(val.trxId ?? "");
      if (clean.length < 6) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["trxId"],
          message: "Transaction / Reference ID is required for online transfers",
        });
      }
      if (!val.receiptPath) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["receiptPath"],
          message: "Receipt screenshot is required for online transfers",
        });
      }
    }
  });

export async function POST(request: NextRequest) {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "CR/GR authorization failed." },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const rl = await enforceRateLimit("crRegister", `cr-tr:${session.userId}`);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many transfer requests. Please wait a moment and try again." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = createTransferSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid transfer details." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const [{ data: entries }, { data: transfers }] = await Promise.all([
    admin
      .from("registrations")
      .select("amount, status")
      .eq("collected_by_staff_id", session.userId)
      .neq("status", "rejected"),
    admin
      .from("cr_transfers")
      .select("amount, status")
      .eq("cr_staff_id", session.userId)
      .in("status", ["pending", "approved"]),
  ]);

  const totalCollected = (entries ?? []).reduce((a, r) => a + r.amount, 0);
  const approvedTotal = (entries ?? [])
    .filter((r) => r.status === "approved")
    .reduce((a, r) => a + r.amount, 0);
  const reservedOrApproved = Math.max(
    (transfers ?? []).reduce((a, t) => a + t.amount, 0),
    approvedTotal
  );
  const remaining = Math.max(0, totalCollected - reservedOrApproved);

  if (remaining <= 0) {
    return NextResponse.json(
      { error: "No remaining balance to transfer to admin." },
      { status: 400 }
    );
  }

  const { data: existingTransfers } = await admin
    .from("cr_transfers")
    .select("amount, transfer_method, notes, status, created_at")
    .eq("cr_staff_id", session.userId)
    .eq("status", "pending");

  const nowMs = Date.now();
  const alreadyPendingRegCodes = new Set<string>();
  for (const t of existingTransfers ?? []) {
    if (
      t.amount === parsed.data.amount &&
      t.transfer_method === parsed.data.transferMethod &&
      nowMs - new Date(t.created_at).getTime() < 12_000
    ) {
      return NextResponse.json(
        { error: "This transfer was just submitted. Please wait a moment." },
        { status: 409 }
      );
    }
    const match = t.notes?.match(/\[Students:\s*([^\]]+)\]/i);
    if (match?.[1]) {
      for (const code of match[1].split(",")) {
        const trimmed = code.trim();
        if (trimmed) alreadyPendingRegCodes.add(trimmed);
      }
    }
  }

  let effectiveAmount = parsed.data.amount;
  let finalNotes = parsed.data.notes?.trim() || "";
  const ownRegId = session.profile.own_registration_id;
  let includesOwnFee = Boolean(parsed.data.isOwnFee);

  if (parsed.data.selectedRegistrationIds && parsed.data.selectedRegistrationIds.length > 0) {
    const uniqueIds = Array.from(new Set(parsed.data.selectedRegistrationIds));
    // Strictly bind CR own fee ONLY if their own_registration_id is actually checked
    includesOwnFee = Boolean(ownRegId && uniqueIds.includes(ownRegId));

    const { data: selectedRegs } = await admin
      .from("registrations")
      .select("id, reg_id, amount, status")
      .eq("collected_by_staff_id", session.userId)
      .in("id", uniqueIds);

    const validPending = (selectedRegs ?? []).filter(
      (r) => r.status === "pending" || r.status === "resubmit"
    );
    if (validPending.length !== uniqueIds.length) {
      return NextResponse.json(
        { error: "One or more selected students are no longer pending." },
        { status: 400 }
      );
    }

    const dupCodes = validPending
      .map((r) => r.reg_id)
      .filter((code) => alreadyPendingRegCodes.has(code));
    if (dupCodes.length > 0) {
      return NextResponse.json(
        {
          error: `Selected entry ${dupCodes[0]} already has a pending settlement request.`,
        },
        { status: 400 }
      );
    }

    effectiveAmount = validPending.reduce((sum, r) => sum + (r.amount || 0), 0);
    const regCodes = validPending.map((r) => r.reg_id).join(", ");
    const tag = `[Students: ${regCodes}]`;
    finalNotes = finalNotes ? `${finalNotes} ${tag}` : tag;
  }

  const roleTag = session.profile.role === "gr" ? "GR" : "CR";
  if (includesOwnFee && !finalNotes.includes("[CR_OWN_FEE]")) {
    finalNotes = finalNotes
      ? `[CR_OWN_FEE] ${finalNotes}`
      : `[CR_OWN_FEE] ${roleTag} Own Fee Settlement`;
  }

  const cleanIssueFlag =
    parsed.data.transferMethod !== "cash" && parsed.data.receiptIssueFlag
      ? parsed.data.receiptIssueFlag.replace(/[\[\]]/g, "").trim()
      : "";
  if (cleanIssueFlag) {
    finalNotes = finalNotes
      ? `${finalNotes} [Slip Issue: ${cleanIssueFlag}]`
      : `[Slip Issue: ${cleanIssueFlag}]`;
  }

  if (effectiveAmount <= 0 || effectiveAmount > remaining) {
    return NextResponse.json(
      {
        error: `Amount exceeds remaining balance (${remaining.toLocaleString()} PKR).`,
      },
      { status: 400 }
    );
  }

  const cleanTrx =
    parsed.data.transferMethod === "cash"
      ? null
      : stripTrxHash(parsed.data.trxId ?? "");

  let receiptSha256: string | null = null;
  if (parsed.data.transferMethod !== "cash") {
    if (parsed.data.receiptPath) {
      const { data: receiptBlob } = await admin.storage
        .from("receipts")
        .download(parsed.data.receiptPath);
      if (receiptBlob) {
        const bytes = new Uint8Array(await receiptBlob.arrayBuffer());
        receiptSha256 = computeBufferSha256(bytes);
      }
    }

    const dupCheck = await findDuplicateReceiptEvidence({
      sha256: receiptSha256,
      trxIds: [cleanTrx],
    });
    const activeConflict = dupCheck.matches.find(
      (m) => m.status.toLowerCase() !== "rejected"
    );
    if (activeConflict) {
      return NextResponse.json(
        {
          error: dupCheck.isDuplicateImage
            ? `This exact receipt image was already submitted (${activeConflict.label}). Please upload a valid new receipt.`
            : `Transaction ID ${cleanTrx} is already used (${activeConflict.label}).`,
        },
        { status: 409 }
      );
    }
  }

  let { data: inserted, error } = await admin
    .from("cr_transfers")
    .insert({
      cr_staff_id: session.userId,
      amount: effectiveAmount,
      transfer_method: parsed.data.transferMethod,
      trx_id: cleanTrx,
      receipt_path: parsed.data.receiptPath ?? null,
      notes: finalNotes || null,
      status: "pending",
    })
    .select("*")
    .single();

  // Zero-downtime fallback if migration 011 has not yet been applied on Supabase
  if (
    error &&
    parsed.data.transferMethod === "jazzcash" &&
    (error.code === "22P02" ||
      error.code === "23514" ||
      /transfer_method|check|enum/i.test(error.message ?? ""))
  ) {
    const taggedNotes = finalNotes
      ? `[Wallet: JazzCash] ${finalNotes}`
      : "[Wallet: JazzCash]";
    const fallbackRes = await admin
      .from("cr_transfers")
      .insert({
        cr_staff_id: session.userId,
        amount: effectiveAmount,
        transfer_method: "easypaisa",
        trx_id: cleanTrx,
        receipt_path: parsed.data.receiptPath ?? null,
        notes: taggedNotes,
        status: "pending",
      })
      .select("*")
      .single();
    inserted = fallbackRes.data;
    error = fallbackRes.error;
  }

  if (error || !inserted) {
    return NextResponse.json(
      { error: "Failed to submit transfer to admin." },
      { status: 500 }
    );
  }

  const resolvedMethod =
    parsed.data.transferMethod === "jazzcash"
      ? ("jazzcash" as const)
      : inserted.transfer_method;

  let receiptUrl: string | null = null;
  if (inserted.receipt_path) {
    const { data: signed } = await admin.storage
      .from("receipts")
      .createSignedUrl(inserted.receipt_path, 300);
    receiptUrl = signed?.signedUrl ?? null;
  }

  await Promise.all([
    ...(receiptSha256
      ? [
          recordReceiptSha256({
            staffId: session.userId,
            transferId: inserted.id,
            sha256: receiptSha256,
            trxId: cleanTrx,
            amount: inserted.amount,
            senderLabel: `${session.profile.full_name} (${roleTag})`,
            status: inserted.status,
          }),
        ]
      : []),
    admin.from("audit_log").insert({
      staff_id: session.userId,
      action: "CR_TRANSFER_SUBMITTED",
      target_id: inserted.id,
      meta: {
        crName: session.profile.full_name,
        crRole: session.profile.role,
        amount: inserted.amount,
        method: resolvedMethod,
        isOwnFee: includesOwnFee,
        ...(cleanIssueFlag ? { receiptIssueFlag: cleanIssueFlag } : {}),
      },
    }),
    recordInstantPaymentConfirmation({
      staffUserId: session.userId,
      targetId: inserted.id,
      submissionType: "transfer",
      amount: inserted.amount,
      method: resolvedMethod,
      submittedAt: inserted.created_at,
      isOwnFee: includesOwnFee,
    }),
  ]);

  return NextResponse.json(
    {
      ok: true,
      transfer: { ...inserted, transfer_method: resolvedMethod },
      receiptUrl,
    },
    { status: 201 }
  );
}

const patchCashReceiptSchema = z.object({
  transferId: z.string().uuid(),
  receiptPath: z
    .string()
    .trim()
    .refine((p) => VALID_RECEIPT_PATH_RE.test(p), {
      message: "Invalid receipt upload reference",
    }),
});

export async function PATCH(request: NextRequest) {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "CR authorization failed." },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const rl = await enforceRateLimit("crRegister", `cr-tr-patch:${session.userId}`);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many receipt uploads. Please wait a moment." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = patchCashReceiptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid receipt payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from("cr_transfers")
    .select("id, cr_staff_id, transfer_method, receipt_path")
    .eq("id", parsed.data.transferId)
    .maybeSingle();

  if (!existing || existing.cr_staff_id !== session.userId) {
    return NextResponse.json({ error: "Transfer not found." }, { status: 404 });
  }

  if (existing.transfer_method !== "cash") {
    return NextResponse.json(
      { error: "One-time receipt upload is only for cash transfers." },
      { status: 400 }
    );
  }

  if (existing.receipt_path) {
    return NextResponse.json(
      { error: "Cash receipt was already uploaded (one-time only)." },
      { status: 409 }
    );
  }

  const { error: updErr } = await admin
    .from("cr_transfers")
    .update({ receipt_path: parsed.data.receiptPath })
    .eq("id", existing.id)
    .is("receipt_path", null);

  if (updErr) {
    return NextResponse.json(
      { error: "Could not save cash receipt." },
      { status: 500 }
    );
  }

  const { data: signed } = await admin.storage
    .from("receipts")
    .createSignedUrl(parsed.data.receiptPath, 300);

  return NextResponse.json({
    ok: true,
    receiptUrl: signed?.signedUrl ?? null,
  });
}
