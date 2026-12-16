"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCircle2,
  Copy,
  FileImage,
  Loader2,
  AlertCircle,
  AlertTriangle,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { BlobSelect, copyToClipboard } from "@/components/ui/motion-kit";
import { Button, Input, Select, ToastProvider, useToast } from "@/components/ui";
import { compressImageClient } from "@/lib/client/compress-image";
import { stripTrxHash } from "@/lib/validation/registration";
import { ReceiptSlipCheckCard } from "@/components/ai/ReceiptSlipCheckCard";

type ReceiptMimeType = "image/jpeg" | "image/png" | "image/webp";

function normalizeReceiptMimeType(
  raw: string,
  fileName?: string
): ReceiptMimeType | null {
  const lower = raw.toLowerCase();
  if (lower === "image/jpeg" || lower === "image/jpg") return "image/jpeg";
  if (lower === "image/png") return "image/png";
  if (lower === "image/webp") return "image/webp";
  const nameLower = (fileName ?? "").toLowerCase();
  if (nameLower.endsWith(".jpg") || nameLower.endsWith(".jpeg")) return "image/jpeg";
  if (nameLower.endsWith(".png")) return "image/png";
  if (nameLower.endsWith(".webp")) return "image/webp";
  return null;
}

async function fileToBase64Receipt(
  file: File
): Promise<{ base64: string; mimeType: ReceiptMimeType } | null> {
  const mimeType = normalizeReceiptMimeType(file.type, file.name);
  if (!mimeType) return null;
  const dataUrl = await new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
  if (!dataUrl) return null;
  const commaIdx = dataUrl.indexOf(",");
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  if (!base64) return null;
  return { base64, mimeType };
}

export interface CrPaymentAccount {
  id: string;
  method: "easypaisa" | "jazzcash" | "bank";
  label: string;
  account_title: string;
  account_number: string;
  bank_name: string | null;
}

export interface CrOnlinePaymentNotice {
  enabled: boolean;
  preferJazzcash: boolean;
  title: string;
  message: string;
}

function OwnFeeInner({
  feeAmount,
  accounts,
  onlinePaymentNotice,
}: {
  feeAmount: number;
  accounts: CrPaymentAccount[];
  onlinePaymentNotice?: CrOnlinePaymentNotice;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const availableMethods = (
    [
      { value: "jazzcash", label: "JazzCash" },
      { value: "easypaisa", label: "Easypaisa" },
      { value: "bank", label: "Bank Transfer" },
    ] as const
  ).filter((opt) =>
    accounts.some(
      (a) => a.method === opt.value && a.account_number.trim().length > 0
    )
  );

  const defaultMethod: "easypaisa" | "jazzcash" | "bank" =
    onlinePaymentNotice?.preferJazzcash &&
    availableMethods.some((m) => m.value === "jazzcash")
      ? "jazzcash"
      : availableMethods[0]?.value ?? "easypaisa";

  const [payMethod, setPayMethod] = useState<"easypaisa" | "jazzcash" | "bank">(
    defaultMethod
  );
  const filteredAccounts = accounts.filter((a) => a.method === payMethod);
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    filteredAccounts[0]?.id ?? accounts[0]?.id ?? ""
  );

  const activeAccount =
    filteredAccounts.find((a) => a.id === selectedAccountId) ??
    filteredAccounts[0] ??
    null;

  const [trxId, setTrxId] = useState("");
  const [payerName, setPayerName] = useState("");
  const [payerRef, setPayerRef] = useState("");
  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [receiptImageData, setReceiptImageData] = useState<{
    base64: string;
    mimeType: ReceiptMimeType;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function handleCopyAccount(num: string) {
    const ok = await copyToClipboard(num);
    if (ok) {
      setCopied(true);
      pushToast("Account number copied", "success");
      setTimeout(() => setCopied(false), 1800);
    }
  }

  async function handleReceiptUpload(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const compressed = await compressImageClient(file, {
        maxLongEdge: 1600,
        quality: 0.8,
        maxBytes: 700 * 1024,
      });
      const fd = new FormData();
      fd.set("purpose", "receipt");
      fd.set("file", compressed);

      const res = await fetch("/api/upload-url", { method: "POST", body: fd });
      const json = (await res.json()) as {
        ok?: boolean;
        path?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.path) {
        setError(json.error ?? "Receipt upload failed.");
        return;
      }
      setReceiptPath(json.path);
      setReceiptPreview(URL.createObjectURL(compressed));
      const encoded = await fileToBase64Receipt(compressed);
      setReceiptImageData(encoded);
      pushToast("Receipt uploaded", "success");
    } catch {
      setError("Network error uploading receipt.");
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!activeAccount) {
      setError("No active account for selected payment method.");
      return;
    }
    if (!receiptPath) {
      setError("Please upload your payment receipt screenshot.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/cr/pay-fee", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payMethod,
          paidToAccountId: activeAccount.id,
          trxId: stripTrxHash(trxId),
          payerName,
          payerRef,
          receiptPath,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error ?? "Unable to submit fee payment.");
        return;
      }
      setReceiptImageData(null);
      pushToast(
        "Your payment request has been received. Please wait while your request is being verified.",
        "success"
      );
      router.refresh();
    } catch {
      setError("Network error submitting payment.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-orange-200 bg-[#faf8f5] p-4 sm:p-5 space-y-4"
    >
      {onlinePaymentNotice?.enabled && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex items-start gap-2.5 text-xs text-amber-950">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-extrabold">{onlinePaymentNotice.title}</p>
            <p className="text-amber-900 mt-0.5 leading-relaxed">
              {onlinePaymentNotice.message}
            </p>
          </div>
        </div>
      )}

      {availableMethods.length > 0 ? (
        <BlobSelect
          fullWidth
          layoutId="cr-own-fee-method"
          value={payMethod}
          onChange={(m) => {
            setPayMethod(m);
            setReceiptImageData(null);
            const first = accounts.find((a) => a.method === m);
            if (first) setSelectedAccountId(first.id);
          }}
          options={[...availableMethods]}
        />
      ) : (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
          No active payment number is registered right now. Please contact Admin.
        </div>
      )}

      {filteredAccounts.length > 1 && (
        <Select
          label="Receiving Account"
          value={selectedAccountId}
          onChange={(e) => setSelectedAccountId(e.target.value)}
        >
          {filteredAccounts.map((acc) => (
            <option key={acc.id} value={acc.id}>
              {acc.label} — {acc.account_title}
            </option>
          ))}
        </Select>
      )}

      {activeAccount && (
        <div className="rounded-xl border border-orange-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <p className="font-bold text-orange-700 uppercase">
              {activeAccount.label} · {feeAmount} PKR
            </p>
            <p className="text-slate-900 font-semibold mt-0.5">
              {activeAccount.account_title}
            </p>
            <p className="font-mono-code text-sm font-bold text-slate-900">
              {activeAccount.account_number}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleCopyAccount(activeAccount.account_number)}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-orange-300 bg-orange-50 px-3 text-xs font-semibold text-orange-700 cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
        >
          <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <Input
        label={
          payMethod === "jazzcash"
            ? "JazzCash Transaction ID (TID)"
            : payMethod === "easypaisa"
              ? "11-Digit TRX ID"
              : "Bank Reference ID"
        }
        value={trxId}
        onChange={(e) => setTrxId(stripTrxHash(e.target.value))}
        required
        placeholder={
          payMethod === "jazzcash"
            ? "012345678901"
            : payMethod === "easypaisa"
              ? "29184756102"
              : "FT261194821"
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input
          label="Sender Name"
          value={payerName}
          onChange={(e) => setPayerName(e.target.value)}
          required
          placeholder="Account holder name"
        />
        <Input
          label="Sender Last 4 Digits"
          value={payerRef}
          inputMode="numeric"
          maxLength={4}
          onChange={(e) => setPayerRef(e.target.value.replace(/\D/g, "").slice(0, 4))}
          required
          placeholder="5586"
        />
      </div>

      <div className="rounded-xl border border-dashed border-[#d9cfc1] bg-white p-3 flex items-center gap-3">
        <div className="h-12 w-12 rounded-lg border border-[#dfd7cb] bg-[#faf8f5] overflow-hidden flex items-center justify-center shrink-0">
          {receiptPreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={receiptPreview}
              alt="Receipt preview"
              className="h-full w-full object-cover"
            />
          ) : (
            <FileImage className="h-5 w-5 text-slate-400" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold text-slate-900">
            {receiptPath ? "Receipt Uploaded ✓" : "Upload Fee Receipt"}
          </p>
          <p className="text-[11px] text-slate-500">JPG, PNG, or WebP · Max 5 MB</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {receiptPath && (
            <button
              type="button"
              onClick={() => {
                setReceiptPath(null);
                setReceiptPreview(null);
                setReceiptImageData(null);
              }}
              className="min-h-[40px] rounded-xl border border-[#dfd7cb] bg-white px-2.5 text-xs font-semibold text-slate-600 hover:border-rose-300 hover:text-rose-700 cursor-pointer"
            >
              Clear
            </button>
          )}
          <label className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-orange-300 bg-orange-50 px-3 text-xs font-semibold text-orange-700 cursor-pointer">
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : receiptPath ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <FileImage className="h-3.5 w-3.5" />
            )}
            {receiptPath ? "Replace" : "Upload"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={uploading}
              onChange={(e) => {
                const selectedFile = e.target.files?.[0];
                e.target.value = "";
                void handleReceiptUpload(selectedFile);
              }}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      {receiptImageData && (
        <ReceiptSlipCheckCard
          mode="cr_own_fee"
          imageBase64={receiptImageData.base64}
          mimeType={receiptImageData.mimeType}
          expectedAmount={feeAmount}
          claimedTrxId={trxId}
          transferMethod={payMethod}
          autoScan={true}
        />
      )}

      <Button type="submit" loading={submitting} disabled={uploading} className="w-full">
        Submit My Party Fee ({feeAmount} PKR)
      </Button>
    </form>
  );
}

export function CrOwnFeeForm(props: {
  feeAmount: number;
  accounts: CrPaymentAccount[];
  onlinePaymentNotice?: CrOnlinePaymentNotice;
}) {
  return (
    <MotionProvider>
      <ToastProvider>
        <OwnFeeInner {...props} />
      </ToastProvider>
    </MotionProvider>
  );
}
