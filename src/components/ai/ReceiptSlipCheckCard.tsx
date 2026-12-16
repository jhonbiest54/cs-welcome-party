"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ScanSearch,
  Sparkles,
} from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";
import type {
  AiReceiptExtraction,
  AiReceiptScanRequestBody,
  AiReceiptScanResponseBody,
} from "@/lib/ai/types";

export interface ReceiptSlipCheckCardProps {
  mode: "cr_precheck" | "cr_own_fee";
  imageBase64: string | null;
  mimeType: "image/jpeg" | "image/png" | "image/webp" | null;
  expectedAmount?: number;
  claimedTrxId?: string;
  transferMethod?: "easypaisa" | "jazzcash" | "bank" | "cash";
  autoScan?: boolean;
  onQualityResult?: (report: {
    hasIssue: boolean;
    issueSummary: string | null;
  }) => void;
}

function normalizeTrx(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.trim().replace(/^#+/, "").replace(/\s+/g, "").toLowerCase();
}

export function ReceiptSlipCheckCard({
  mode,
  imageBase64,
  mimeType,
  expectedAmount,
  claimedTrxId,
  transferMethod,
  autoScan = false,
  onQualityResult,
}: ReceiptSlipCheckCardProps) {
  const [scanning, setScanning] = useState(false);
  const [extraction, setExtraction] = useState<AiReceiptExtraction | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  // Keep latest optional metadata in refs so auto-scan only re-triggers on new image
  const metaRef = useRef({ expectedAmount, claimedTrxId, transferMethod });
  useEffect(() => {
    metaRef.current = { expectedAmount, claimedTrxId, transferMethod };
  }, [expectedAmount, claimedTrxId, transferMethod]);

  const abortInFlight = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const runScan = useCallback(
    async (img: string, mime: "image/jpeg" | "image/png" | "image/webp") => {
      abortInFlight();
      const controller = new AbortController();
      abortRef.current = controller;

      setScanning(true);
      setErrorMsg(null);

      try {
        const {
          expectedAmount: expAmt,
          claimedTrxId: trx,
          transferMethod: method,
        } = metaRef.current;

        const payload: AiReceiptScanRequestBody = {
          mode,
          imageBase64: img,
          mimeType: mime,
          ...(typeof expAmt === "number" && Number.isFinite(expAmt) && expAmt > 0
            ? { expectedAmount: expAmt }
            : {}),
          ...(trx && trx.trim().length > 0
            ? { claimedTrxId: trx.trim() }
            : {}),
          ...(method ? { transferMethod: method } : {}),
        };

        const res = await fetch("/api/ai/receipt-scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        const data = (await res.json().catch(() => null)) as
          | (AiReceiptScanResponseBody & { error?: string })
          | { error?: string }
          | null;

        if (controller.signal.aborted) return;

        if (!res.ok || !data || !("ok" in data) || !data.ok) {
          if (res.status === 429) {
            setErrorMsg(
              data?.error ||
                "Slip check rate limit reached. You can still submit your form normally."
            );
          } else if (res.status === 503) {
            setErrorMsg(
              data?.error ||
                "AI slip check is temporarily unavailable. You can still submit manually."
            );
          } else {
            setErrorMsg(
              data?.error ||
                "Could not read slip automatically. Please double-check your TRX ID and amount."
            );
          }
          return;
        }

        setExtraction(data.extraction);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setErrorMsg("Network error during slip check. You can still submit normally.");
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setScanning(false);
        }
      }
    },
    [abortInFlight, mode]
  );

  // Reset & optionally auto-scan when imageBase64/mimeType changes
  useEffect(() => {
    abortInFlight();
    setExtraction(null);
    setErrorMsg(null);
    setScanning(false);

    if (!imageBase64 || !mimeType) {
      return;
    }

    if (autoScan) {
      void runScan(imageBase64, mimeType);
    }

    return () => {
      abortInFlight();
    };
  }, [imageBase64, mimeType, autoScan, abortInFlight, runScan]);

  // Compute live advisory match status in case user updates TRX ID or amount after scan
  const effectiveMatches = useMemo(() => {
    if (!extraction) {
      return {
        amountMatch: "unknown" as const,
        trxMatch: "unknown" as const,
      };
    }

    let amountMatch: "match" | "mismatch" | "unknown" = extraction.amountMatch;
    if (
      extraction.amountPkr !== null &&
      typeof expectedAmount === "number" &&
      Number.isFinite(expectedAmount) &&
      expectedAmount > 0
    ) {
      amountMatch =
        Math.round(extraction.amountPkr) === Math.round(expectedAmount)
          ? "match"
          : "mismatch";
    }

    let trxMatch: "match" | "mismatch" | "unknown" = extraction.trxMatch;
    const normExtracted = normalizeTrx(extraction.trxId);
    const normClaimed = normalizeTrx(claimedTrxId);
    if (normExtracted && normClaimed) {
      trxMatch = normExtracted === normClaimed ? "match" : "mismatch";
    }

    return { amountMatch, trxMatch };
  }, [extraction, expectedAmount, claimedTrxId]);

  // Notify parent when extraction or match status reveals a quality/clarity/mismatch issue
  useEffect(() => {
    if (!onQualityResult) return;
    if (!extraction) {
      onQualityResult({ hasIssue: false, issueSummary: null });
      return;
    }
    const issues: string[] = [];
    if (extraction.blurryWarning) issues.push("Blurry image");
    if (extraction.croppedWarning) issues.push("Cropped slip");
    if (!extraction.qualityOk && !extraction.blurryWarning && !extraction.croppedWarning) {
      issues.push("Unclear or incomplete slip");
    }
    if (effectiveMatches.amountMatch === "mismatch") issues.push("Amount mismatch");
    if (effectiveMatches.trxMatch === "mismatch") issues.push("TRX ID mismatch");

    onQualityResult({
      hasIssue: issues.length > 0,
      issueSummary: issues.length > 0 ? issues.join(", ") : null,
    });
  }, [extraction, effectiveMatches, onQualityResult]);

  if (!imageBase64 || !mimeType) {
    return null;
  }

  const hasWarnings = Boolean(
    extraction &&
      (!extraction.qualityOk ||
        extraction.blurryWarning ||
        extraction.croppedWarning ||
        effectiveMatches.amountMatch === "mismatch" ||
        effectiveMatches.trxMatch === "mismatch")
  );

  const allMatched = Boolean(
    extraction &&
      !hasWarnings &&
      (effectiveMatches.amountMatch === "match" ||
        effectiveMatches.trxMatch === "match")
  );

  return (
    <div
      aria-live="polite"
      className={`rounded-2xl border p-3.5 space-y-2.5 shadow-2xs transition-colors ${
        hasWarnings
          ? "border-amber-300 bg-gradient-to-br from-[#fffaf5] to-white"
          : "border-[#e7dfd4] bg-white"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-orange-50 border border-orange-200 text-[#FF6B00] flex items-center justify-center shrink-0">
            <ScanSearch className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-slate-900">
              AI Receipt Slip Check
            </p>
            <p className="text-[10px] text-slate-500">
              Advisory pre-check only — never blocks submission
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={scanning}
          onClick={() => void runScan(imageBase64, mimeType)}
          className="min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-[#FF6B00] hover:bg-[#e66000] disabled:opacity-55 disabled:pointer-events-none px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs transition-colors cursor-pointer shrink-0"
        >
          {scanning ? (
            <>
              <RefreshCw className="h-3 w-3 animate-spin" />
              <span>Checking...</span>
            </>
          ) : extraction || errorMsg ? (
            <>
              <RefreshCw className="h-3 w-3" />
              <span>Re-check Slip</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3 w-3" />
              <span>AI Slip Check</span>
            </>
          )}
        </button>
      </div>

      {scanning && (
        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-3 gap-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
          <Skeleton className="h-4 w-3/4" />
        </div>
      )}

      {!scanning && errorMsg && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 flex items-start gap-2"
        >
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!scanning && extraction && (
        <div className="space-y-2.5 pt-0.5">
          {/* Status / Warning Badges */}
          <div className="flex flex-wrap gap-1.5">
            {allMatched && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                Slip details look good
              </span>
            )}
            {effectiveMatches.amountMatch === "match" && !allMatched && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                Amount matches
              </span>
            )}
            {effectiveMatches.trxMatch === "match" && !allMatched && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                TRX ID matches
              </span>
            )}
            {effectiveMatches.amountMatch === "mismatch" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700">
                <AlertTriangle className="h-3 w-3" />
                Amount mismatch
              </span>
            )}
            {effectiveMatches.trxMatch === "mismatch" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700">
                <AlertTriangle className="h-3 w-3" />
                TRX ID mismatch
              </span>
            )}
            {extraction.blurryWarning && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                <AlertTriangle className="h-3 w-3" />
                Blurry image
              </span>
            )}
            {extraction.croppedWarning && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                <AlertTriangle className="h-3 w-3" />
                Cropped slip
              </span>
            )}
          </div>

          {/* Extracted Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Amount
              </p>
              <p className="font-mono-code font-bold text-slate-900 mt-0.5">
                {extraction.amountPkr !== null
                  ? `${extraction.amountPkr.toLocaleString()} PKR`
                  : "Not detected"}
              </p>
            </div>
            <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Date
              </p>
              <p className="font-mono-code font-semibold text-slate-800 mt-0.5 truncate">
                {extraction.dateText || "Not detected"}
              </p>
            </div>
            <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Transaction ID
              </p>
              <p className="font-mono-code font-bold text-slate-900 mt-0.5 break-all">
                {extraction.trxId || "Not detected"}
              </p>
            </div>
          </div>

          {extraction.summary && (
            <p className="text-[11px] text-slate-600 leading-snug">
              {extraction.summary}
            </p>
          )}
          {hasWarnings && (
            <p className="text-[10.5px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Slip quality issue flagged — you can re-upload a clearer image or submit anyway (this flag will be shown to Admin).
            </p>
          )}
        </div>
      )}
    </div>
  );
}
