"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileQuestion,
  RefreshCw,
  ScanSearch,
} from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";
import type {
  AiDuplicateReceiptCheck,
  AiReceiptExtraction,
  AiReceiptScanRequestBody,
  AiReceiptScanResponseBody,
} from "@/lib/ai/types";

export interface AdminReceiptReadoutProps {
  transferId: string;
  hasReceipt: boolean;
  claimedAmountPkr: number;
  claimedTrxId?: string | null;
  transferMethod?: "easypaisa" | "jazzcash" | "bank" | "cash";
}

function normalizeTrx(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.trim().replace(/^#+/, "").replace(/\s+/g, "").toLowerCase();
}

export function AdminReceiptReadout({
  transferId,
  hasReceipt,
  claimedAmountPkr,
  claimedTrxId,
  transferMethod,
}: AdminReceiptReadoutProps) {
  const [scanning, setScanning] = useState(false);
  const [extraction, setExtraction] = useState<AiReceiptExtraction | null>(null);
  const [duplicateCheck, setDuplicateCheck] =
    useState<AiDuplicateReceiptCheck | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const metaRef = useRef({ claimedAmountPkr, claimedTrxId, transferMethod });

  useEffect(() => {
    metaRef.current = { claimedAmountPkr, claimedTrxId, transferMethod };
  }, [claimedAmountPkr, claimedTrxId, transferMethod]);

  const abortInFlight = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const runScan = useCallback(
    async (targetTransferId: string) => {
      if (!targetTransferId) return;

      abortInFlight();
      const controller = new AbortController();
      abortRef.current = controller;

      setScanning(true);
      setErrorMsg(null);

      try {
        const {
          claimedAmountPkr: expectedAmount,
          claimedTrxId: trx,
          transferMethod: method,
        } = metaRef.current;

        const cleanTrx = trx?.trim() || undefined;
        const payload: AiReceiptScanRequestBody = {
          mode: "admin_settlement",
          transferId: targetTransferId,
          expectedAmount,
          claimedTrxId: cleanTrx,
          transferMethod: method,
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
                "AI receipt scan rate limit reached. Review the receipt image manually."
            );
          } else if (res.status === 503) {
            setErrorMsg(
              data?.error ||
                "AI receipt readout is temporarily unavailable. Review the receipt image manually."
            );
          } else {
            setErrorMsg(
              data?.error ||
                "Could not extract receipt fields automatically. Please verify manually."
            );
          }
          return;
        }

        setExtraction(data.extraction);
        setDuplicateCheck(data.duplicateCheck ?? null);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setErrorMsg(
          "Network error while scanning receipt. Please verify the slip visually."
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setScanning(false);
        }
      }
    },
    [abortInFlight]
  );

  useEffect(() => {
    abortInFlight();
    setExtraction(null);
    setDuplicateCheck(null);
    setErrorMsg(null);
    setScanning(false);

    if (!hasReceipt || !transferId) {
      return;
    }

    void runScan(transferId);

    return () => {
      abortInFlight();
    };
  }, [transferId, hasReceipt, abortInFlight, runScan]);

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
      typeof claimedAmountPkr === "number" &&
      Number.isFinite(claimedAmountPkr) &&
      claimedAmountPkr > 0
    ) {
      amountMatch =
        Math.round(extraction.amountPkr) === Math.round(claimedAmountPkr)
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
  }, [extraction, claimedAmountPkr, claimedTrxId]);

  if (!hasReceipt) {
    return (
      <div className="rounded-xl border border-[#e7dfd4] bg-[#faf8f5] px-3 py-2.5 flex items-center gap-2 text-xs text-slate-600">
        <FileQuestion className="h-4 w-4 text-slate-400 shrink-0" />
        <span>No receipt image attached for AI scan.</span>
      </div>
    );
  }

  return (
    <div
      aria-live="polite"
      className="rounded-xl border border-[#e7dfd4] bg-white p-3 space-y-2.5 shadow-2xs text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-orange-50 border border-orange-200 text-[#FF6B00] flex items-center justify-center shrink-0">
            <ScanSearch className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-slate-900">
              AI Receipt Readout
            </p>
            <p className="text-[10px] text-slate-500">
              Advisory only — Admin approves or rejects manually
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={scanning}
          onClick={() => void runScan(transferId)}
          className="min-h-[32px] inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 hover:bg-orange-100 disabled:opacity-55 disabled:pointer-events-none px-2.5 py-1 text-[11px] font-bold text-[#FF6B00] transition-colors cursor-pointer shrink-0"
        >
          <RefreshCw className={`h-3 w-3 ${scanning ? "animate-spin" : ""}`} />
          <span>{scanning ? "Scanning..." : "Re-scan"}</span>
        </button>
      </div>

      {scanning && (
        <div className="space-y-2 pt-0.5">
          <div className="grid grid-cols-2 gap-2">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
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
        <div className="space-y-2.5">
          {(duplicateCheck?.isDuplicateImage || duplicateCheck?.isDuplicateTrx) && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2.5 text-[11px] text-rose-900 space-y-1.5">
              <p className="font-extrabold flex items-center gap-1.5 text-rose-800">
                <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                {duplicateCheck.isDuplicateImage && duplicateCheck.isDuplicateTrx
                  ? "DUPLICATE RECEIPT IMAGE & TRX ID DETECTED"
                  : duplicateCheck.isDuplicateImage
                    ? "DUPLICATE RECEIPT IMAGE DETECTED"
                    : "DUPLICATE TRX ID DETECTED"}
              </p>
              <div className="space-y-1">
                {duplicateCheck.matches.slice(0, 3).map((m, idx) => (
                  <p key={`${m.id}-${idx}`} className="text-[10.5px] text-rose-800">
                    • {m.label} — {m.amountPkr.toLocaleString()} PKR ({m.status.toUpperCase()})
                    {m.trxId ? ` · TRX: ${m.trxId}` : ""}
                  </p>
                ))}
              </div>
            </div>
          )}

          {/* Match & Quality Badges */}
          <div className="flex flex-wrap gap-1.5">
            {effectiveMatches.amountMatch === "match" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                Amount: Match ({claimedAmountPkr.toLocaleString()} PKR)
              </span>
            )}
            {effectiveMatches.amountMatch === "mismatch" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700">
                <AlertTriangle className="h-3 w-3" />
                Amount: Mismatch (Claimed {claimedAmountPkr.toLocaleString()} PKR)
              </span>
            )}
            {effectiveMatches.amountMatch === "unknown" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                <FileQuestion className="h-3 w-3" />
                Amount: Unknown
              </span>
            )}

            {claimedTrxId?.trim() && effectiveMatches.trxMatch === "match" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                TRX: Match
              </span>
            )}
            {claimedTrxId?.trim() && effectiveMatches.trxMatch === "mismatch" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-700">
                <AlertTriangle className="h-3 w-3" />
                TRX: Mismatch
              </span>
            )}
            {claimedTrxId?.trim() && effectiveMatches.trxMatch === "unknown" && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[10px] font-bold text-slate-600">
                <FileQuestion className="h-3 w-3" />
                TRX: Unknown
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
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-[#ede4d8] bg-[#faf8f5] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Amount
              </p>
              <p className="font-mono-code font-bold text-slate-900 mt-0.5">
                {extraction.amountPkr !== null
                  ? `${extraction.amountPkr.toLocaleString()} PKR`
                  : "Not detected"}
              </p>
            </div>
            <div className="rounded-lg border border-[#ede4d8] bg-[#faf8f5] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Transaction ID
              </p>
              <p className="font-mono-code font-bold text-slate-900 mt-0.5 break-all">
                {extraction.trxId || "Not detected"}
              </p>
            </div>
            <div className="rounded-lg border border-[#ede4d8] bg-[#faf8f5] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Sender / Bank
              </p>
              <p className="font-semibold text-slate-800 mt-0.5 truncate">
                {extraction.senderOrBank || "Not detected"}
              </p>
            </div>
            <div className="rounded-lg border border-[#ede4d8] bg-[#faf8f5] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Date
              </p>
              <p className="font-mono-code font-semibold text-slate-800 mt-0.5 truncate">
                {extraction.dateText || "Not detected"}
              </p>
            </div>
          </div>

          {extraction.warnings.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-[11px] text-amber-900">
              {extraction.warnings.map((w, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </li>
              ))}
            </ul>
          )}

          {extraction.summary && (
            <p className="text-[11px] text-slate-600 leading-snug">
              {extraction.summary}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
