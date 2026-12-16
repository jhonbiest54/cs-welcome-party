import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { detectImageMagicBytes } from "@/lib/validation/upload";
import {
  buildReceiptScanPrompts,
  normalizeReceiptExtraction,
} from "@/lib/ai/prompts";
import { enforceAiRateLimit } from "@/lib/ai/rate-limit";
import { AiRouterError, callAi } from "@/lib/ai/router";
import {
  computeBufferSha256,
  findDuplicateReceiptEvidence,
  recordReceiptSha256,
} from "@/lib/ai/duplicate-receipt";
import type { AiReceiptScanResponseBody } from "@/lib/ai/types";

export const maxDuration = 30;

const MAX_DECODED_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_BASE64_CHARS = 5_600_000;
const MAX_JSON_BODY_BYTES = 6_000_000;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

const receiptScanBodySchema = z.object({
  mode: z.enum(["cr_precheck", "cr_own_fee", "admin_settlement"]),
  transferId: z.string().trim().uuid("Invalid transfer ID.").nullish(),
  imageBase64: z.string().nullish(),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]).nullish(),
  expectedAmount: z.preprocess(
    (val) => (val === null || val === undefined || val === "" ? undefined : val),
    z.coerce
      .number()
      .finite("Expected amount must be a valid number.")
      .positive("Expected amount must be greater than 0.")
      .max(1_000_000, "Expected amount is out of range.")
      .optional()
  ),
  claimedTrxId: z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
    z.string().trim().max(60, "Claimed TRX ID is too long.").nullish()
  ),
  transferMethod: z.enum(["easypaisa", "jazzcash", "bank", "cash"]).nullish(),
});

export async function POST(request: NextRequest) {
  try {
    const session = await checkStaffSession({
      allowedRoles: ["cr", "gr", "admin", "super_admin"],
      requireAdminAal2: false,
      allowCrWaitlistStatus: true,
    });

    if (!session.ok) {
      return NextResponse.json(
        {
          error:
            session.code === "UNAUTHENTICATED"
              ? "Authentication required."
              : "You do not have permission to scan receipts.",
        },
        { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
      );
    }

    const { profile } = session;

    const rl = await enforceAiRateLimit("receiptScan", profile.user_id);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many receipt scans. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BODY_BYTES) {
        return NextResponse.json(
          { error: "Receipt payload is too large (max 4 MB image)." },
          { status: 413 }
        );
      }
    }

    let rawText: string;
    try {
      rawText = await request.text();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (Buffer.byteLength(rawText, "utf8") > MAX_JSON_BODY_BYTES) {
      return NextResponse.json(
        { error: "Receipt payload is too large (max 4 MB image)." },
        { status: 413 }
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const parsed = receiptScanBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid receipt scan request." },
        { status: 400 }
      );
    }

    const { mode } = parsed.data;

    if (mode === "cr_own_fee" && (profile.role === "cr" || profile.role === "gr")) {
      if (
        profile.onboarding_status !== "fee_required" &&
        profile.onboarding_status !== "active"
      ) {
        return NextResponse.json(
          {
            error:
              "Own-fee receipt check is only available once your account is approved for fee submission.",
          },
          { status: 403 }
        );
      }
    }

    if (
      mode === "cr_precheck" &&
      (profile.role === "cr" || profile.role === "gr") &&
      (profile.onboarding_status !== "active" || !profile.active)
    ) {
      return NextResponse.json(
        { error: "CR/GR account must be active to run receipt pre-checks." },
        { status: 403 }
      );
    }

    if (
      mode === "admin_settlement" &&
      profile.role !== "admin" &&
      profile.role !== "super_admin"
    ) {
      return NextResponse.json(
        { error: "Only administrators can scan settlement transfers." },
        { status: 403 }
      );
    }

    let imageBase64: string;
    let imageMime: "image/jpeg" | "image/png" | "image/webp";
    let imageSha256 = "";
    let expectedAmount = parsed.data.expectedAmount;
    let claimedTrxId = parsed.data.claimedTrxId ?? undefined;
    let transferMethod = parsed.data.transferMethod ?? undefined;

    if (mode === "admin_settlement") {
      const transferId = parsed.data.transferId;
      if (!transferId) {
        return NextResponse.json(
          { error: "transferId is required for admin settlement scan." },
          { status: 400 }
        );
      }

      const admin = createSupabaseAdminClient();
      const { data: row, error: rowError } = await admin
        .from("cr_transfers")
        .select("id, amount, trx_id, transfer_method, receipt_path")
        .eq("id", transferId)
        .maybeSingle();

      if (rowError) {
        return NextResponse.json(
          { error: "Unable to load transfer record." },
          { status: 500 }
        );
      }

      if (!row) {
        return NextResponse.json(
          { error: "Transfer not found." },
          { status: 404 }
        );
      }

      if (!row.receipt_path) {
        return NextResponse.json(
          { error: "This transfer does not have an uploaded receipt." },
          { status: 400 }
        );
      }

      const { data: fileBlob, error: downloadError } = await admin.storage
        .from("receipts")
        .download(row.receipt_path);

      if (downloadError || !fileBlob) {
        return NextResponse.json(
          { error: "Receipt file could not be loaded from storage." },
          { status: 404 }
        );
      }

      if (fileBlob.size > MAX_DECODED_IMAGE_BYTES) {
        return NextResponse.json(
          { error: "Receipt image exceeds the 4 MB size limit." },
          { status: 413 }
        );
      }

      const arrayBuffer = await fileBlob.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);

      if (bytes.length === 0) {
        return NextResponse.json(
          { error: "Receipt image is empty." },
          { status: 400 }
        );
      }

      if (bytes.length > MAX_DECODED_IMAGE_BYTES) {
        return NextResponse.json(
          { error: "Receipt image exceeds the 4 MB size limit." },
          { status: 413 }
        );
      }

      const detected = detectImageMagicBytes(bytes);
      if (!detected) {
        return NextResponse.json(
          {
            error:
              "Unsupported receipt image format. Only JPG, PNG, and WebP images are supported.",
          },
          { status: 400 }
        );
      }

      imageBase64 = Buffer.from(bytes).toString("base64");
      imageMime = detected.mime;
      imageSha256 = computeBufferSha256(bytes);
      expectedAmount = expectedAmount ?? row.amount;
      claimedTrxId = claimedTrxId ?? row.trx_id ?? undefined;
      transferMethod = transferMethod ?? row.transfer_method;
    } else {
      const rawImageInput = parsed.data.imageBase64?.trim();
      if (!rawImageInput) {
        return NextResponse.json(
          { error: "Receipt image is required." },
          { status: 400 }
        );
      }

      const strippedBase64 = rawImageInput
        .replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/i, "")
        .replace(/\s+/g, "");

      if (strippedBase64.length > MAX_BASE64_CHARS) {
        return NextResponse.json(
          { error: "Receipt image exceeds the 4 MB size limit." },
          { status: 413 }
        );
      }

      if (!strippedBase64 || !BASE64_PATTERN.test(strippedBase64)) {
        return NextResponse.json(
          { error: "Invalid base64 receipt image data." },
          { status: 400 }
        );
      }

      const bytes = Buffer.from(strippedBase64, "base64");
      if (bytes.length === 0) {
        return NextResponse.json(
          { error: "Receipt image is empty." },
          { status: 400 }
        );
      }

      if (bytes.length > MAX_DECODED_IMAGE_BYTES) {
        return NextResponse.json(
          { error: "Receipt image exceeds the 4 MB size limit." },
          { status: 413 }
        );
      }

      const detected = detectImageMagicBytes(bytes);
      if (!detected) {
        return NextResponse.json(
          {
            error:
              "Unsupported receipt image format. Only JPG, PNG, and WebP images are allowed.",
          },
          { status: 400 }
        );
      }

      imageBase64 = bytes.toString("base64");
      imageMime = detected.mime;
      imageSha256 = computeBufferSha256(bytes);
    }

    const { systemPrompt, userPrompt } = buildReceiptScanPrompts(
      mode,
      expectedAmount,
      claimedTrxId,
      transferMethod
    );

    const result = await callAi({
      systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
      image: {
        base64: imageBase64,
        mimeType: imageMime,
      },
      jsonMode: true,
      maxOutputTokens: 550,
      temperature: 0.1,
      timeoutMs: 6500,
      providerOrder: ["gemini", "groq", "openrouter"],
    });

    const extraction = normalizeReceiptExtraction(
      result.text,
      expectedAmount,
      claimedTrxId
    );

    const duplicateCheck = await findDuplicateReceiptEvidence({
      sha256: imageSha256 || null,
      trxIds: [extraction.trxId, claimedTrxId],
      excludeTransferId: parsed.data.transferId ?? null,
    });

    if (duplicateCheck.isDuplicateImage) {
      extraction.warnings.unshift(
        "DUPLICATE RECEIPT IMAGE: This exact receipt image was already uploaded earlier!"
      );
    }
    if (duplicateCheck.isDuplicateTrx) {
      extraction.warnings.unshift(
        "DUPLICATE TRX ID: This Transaction ID already exists in another payment record!"
      );
    }

    if (mode === "admin_settlement" && parsed.data.transferId && imageSha256) {
      void recordReceiptSha256({
        staffId: session.userId,
        transferId: parsed.data.transferId,
        sha256: imageSha256,
        trxId: extraction.trxId ?? claimedTrxId ?? null,
        amount: expectedAmount ?? extraction.amountPkr ?? 0,
        status: "scanned",
      }).catch(() => {});
    }

    const responseBody: AiReceiptScanResponseBody = {
      ok: true,
      extraction,
      claimedAmountPkr:
        typeof expectedAmount === "number" &&
        Number.isFinite(expectedAmount) &&
        expectedAmount > 0
          ? Math.round(expectedAmount)
          : null,
      provider: result.provider,
      duplicateCheck,
    };

    return NextResponse.json(responseBody);
  } catch (err) {
    if (err instanceof AiRouterError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Unable to process AI request right now." },
      { status: 500 }
    );
  }
}
