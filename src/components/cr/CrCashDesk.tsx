"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  AlertCircle,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  Loader2,
  Lock,
  QrCode,
  Send,
  Upload,
  Users,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { BlurReveal, copyToClipboard } from "@/components/ui/motion-kit";
import { Button, Input, Select, ToastProvider, useToast } from "@/components/ui";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { compressImageClient } from "@/lib/client/compress-image";
import { normalizePakPhone } from "@/lib/validation/upload";

export interface CrPaymentAccount {
  id: string;
  method: "easypaisa" | "bank";
  label: string;
  account_title: string;
  account_number: string;
  bank_name: string | null;
  iban: string | null;
}

export interface CrStudentEntry {
  id: string;
  regId: string;
  fullName: string;
  phone: string;
  cnic: string | null;
  payMethod: "cash" | "easypaisa" | "bank";
  amount: number;
  status: string;
  createdAt: string;
  passDownloadUrl?: string | null;
  checkedIn?: boolean;
}

export interface CrTransferItem {
  id: string;
  amount: number;
  transferMethod: "cash" | "easypaisa" | "bank";
  trxId: string | null;
  notes: string | null;
  status: "pending" | "approved" | "rejected";
  adminNotes: string | null;
  createdAt: string;
  reviewedAt: string | null;
  receiptUrl: string | null;
  adminReceiptUrl: string | null;
}

interface CrCashDeskProps {
  staffName: string;
  role: "cr" | "gr";
  assignedProgram: string;
  assignedSemester: number;
  assignedSection: string;
  feeAmount: number;
  cashOpen: boolean;
  crPassesEnabled: boolean;
  initialCount: number;
  initialTotalCash: number;
  paymentAccounts: CrPaymentAccount[];
  initialEntries: CrStudentEntry[];
  initialTransfers: CrTransferItem[];
}

function formatCnicInput(value: string): string {
  const digits = value.replace(/\D/g, "").slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

function CashDeskInner({
  staffName,
  role,
  assignedProgram,
  assignedSemester,
  assignedSection,
  feeAmount,
  cashOpen,
  crPassesEnabled,
  initialCount,
  initialTotalCash,
  paymentAccounts,
  initialEntries,
  initialTransfers,
}: CrCashDeskProps) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [activeTab, setActiveTab] = useState<"collect" | "transfer" | "passes">("collect");
  const [count, setCount] = useState(initialCount);
  const [totalCash, setTotalCash] = useState(initialTotalCash);
  const [entries, setEntries] = useState<CrStudentEntry[]>(initialEntries);
  const [transfers, setTransfers] = useState<CrTransferItem[]>(initialTransfers);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);

  // Student collection form state (clean student details only)
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [cnic, setCnic] = useState("");
  const [email, setEmail] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState<{
    regId: string;
    studentName: string;
  } | null>(null);

  const approvedEntries = entries.filter((e) => e.status === "approved");
  const approvedTotal = approvedEntries.reduce((sum, e) => sum + e.amount, 0);

  // Transfer to Admin state
  const settledOrPending = Math.max(
    transfers
      .filter((t) => t.status === "pending" || t.status === "approved")
      .reduce((sum, t) => sum + t.amount, 0),
    approvedTotal
  );
  const remainingBalance = Math.max(0, totalCash - settledOrPending);

  const [trAmount, setTrAmount] = useState(
    remainingBalance > 0 ? String(remainingBalance) : ""
  );
  const [trMethod, setTrMethod] = useState<"cash" | "easypaisa" | "bank">("cash");
  const [trTrxId, setTrTrxId] = useState("");
  const [trReceiptPath, setTrReceiptPath] = useState<string | null>(null);
  const [trUploadingReceipt, setTrUploadingReceipt] = useState(false);
  const [trNotes, setTrNotes] = useState("");
  const [trSubmitting, setTrSubmitting] = useState(false);
  const [trError, setTrError] = useState<string | null>(null);
  const [uploadingCashReceiptId, setUploadingCashReceiptId] = useState<string | null>(null);

  async function uploadReceiptFile(
    file: File | undefined,
    onDone: (path: string) => void,
    setBusy: (b: boolean) => void,
    setErr: (e: string | null) => void
  ) {
    if (!file) return;
    setErr(null);
    setBusy(true);
    try {
      const compressed = await compressImageClient(file, {
        maxLongEdge: 1200,
        quality: 0.78,
        centerFace: false,
      });
      const fd = new FormData();
      fd.set("purpose", "receipt");
      fd.set("file", compressed);

      const res = await fetch("/api/upload-url", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        path?: string;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.path) {
        const msg = json?.error ?? "Receipt upload failed.";
        setErr(msg);
        pushToast(msg, "error");
        return;
      }

      onDone(json.path);
      pushToast("Receipt uploaded", "success");
    } catch {
      setErr("Network error uploading receipt.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitStudent(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!normalizePakPhone(phone)) {
      setError("Enter a valid Pakistani mobile number (e.g. 03001234567).");
      return;
    }

    if (cnic.replace(/\D/g, "").length !== 13) {
      setError("Enter a valid 13-digit CNIC (e.g. 16101-1234567-1).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/cr/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          cnic: cnic.trim(),
          email: email.trim(),
          payMethod: "cash",
        }),
      });

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        regId?: string;
        stats?: { count: number; totalCash: number };
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.regId) {
        const msg = json?.error ?? "Unable to record student entry.";
        setError(msg);
        pushToast(msg, "error");
        return;
      }

      if (json.stats) {
        setCount(json.stats.count);
        setTotalCash(json.stats.totalCash);
      }

      const createdEntry: CrStudentEntry = {
        id: crypto.randomUUID(),
        regId: json.regId,
        fullName: fullName.trim(),
        phone: phone.trim(),
        cnic: cnic.trim(),
        payMethod: "cash",
        amount: feeAmount,
        status: "pending",
        createdAt: new Date().toISOString(),
      };
      setEntries((prev) => [createdEntry, ...prev]);

      setLastSubmitted({
        regId: json.regId,
        studentName: fullName.trim(),
      });

      // Reset form cleanly for fast next entry
      setFullName("");
      setPhone("");
      setCnic("");
      setEmail("");
      pushToast(`Recorded ${json.regId}`, "success");
      router.refresh();
    } catch {
      setError("Network error submitting entry.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitTransfer(e: FormEvent) {
    e.preventDefault();
    setTrError(null);

    const parsedAmount = Number(trAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setTrError("Enter a valid transfer amount.");
      return;
    }
    if (parsedAmount > remainingBalance) {
      setTrError(
        `Transfer amount exceeds your remaining cash balance (${remainingBalance.toLocaleString()} PKR).`
      );
      return;
    }

    if (trMethod !== "cash") {
      if (trTrxId.trim().length < 6) {
        setTrError("Enter Transaction / Reference ID for online transfer.");
        return;
      }
      if (!trReceiptPath) {
        setTrError("Upload your transfer receipt screenshot.");
        return;
      }
    }

    setTrSubmitting(true);
    try {
      const res = await fetch("/api/cr/transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: parsedAmount,
          transferMethod: trMethod,
          trxId: trMethod === "cash" ? null : trTrxId.trim(),
          receiptPath: trMethod === "cash" ? null : trReceiptPath,
          notes: trNotes.trim() || null,
        }),
      });

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        transfer?: {
          id: string;
          amount: number;
          transfer_method: "cash" | "easypaisa" | "bank";
          trx_id: string | null;
          notes: string | null;
          status: "pending" | "approved" | "rejected";
          admin_notes: string | null;
          created_at: string;
          reviewed_at: string | null;
        };
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.transfer) {
        const msg = json?.error ?? "Failed to submit transfer.";
        setTrError(msg);
        pushToast(msg, "error");
        return;
      }

      const t = json.transfer;
      setTransfers((prev) => [
        {
          id: t.id,
          amount: t.amount,
          transferMethod: t.transfer_method,
          trxId: t.trx_id,
          notes: t.notes,
          status: t.status,
          adminNotes: t.admin_notes,
          createdAt: t.created_at,
          reviewedAt: t.reviewed_at,
          receiptUrl: null,
          adminReceiptUrl: null,
        },
        ...prev,
      ]);

      setTrAmount("");
      setTrTrxId("");
      setTrReceiptPath(null);
      setTrNotes("");
      pushToast("Transfer submitted to Admin for approval.", "success");
      router.refresh();
    } catch {
      setTrError("Network error submitting transfer.");
    } finally {
      setTrSubmitting(false);
    }
  }

  async function handleDownloadPass(entry: CrStudentEntry) {
    if (entry.passDownloadUrl) {
      const a = document.createElement("a");
      a.href = entry.passDownloadUrl;
      a.download = `${entry.fullName.replace(/[^a-zA-Z0-9_-]+/g, "_")}-${entry.regId}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    setDownloadingId(entry.id);
    try {
      const res = await fetch("/api/cr/passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registrationId: entry.id }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        downloadUrl?: string;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.downloadUrl) {
        pushToast(json?.error ?? "Unable to generate pass.", "error");
        return;
      }

      setEntries((prev) =>
        prev.map((item) =>
          item.id === entry.id
            ? { ...item, passDownloadUrl: json.downloadUrl }
            : item
        )
      );

      const a = document.createElement("a");
      a.href = json.downloadUrl;
      a.download = `${entry.fullName.replace(/[^a-zA-Z0-9_-]+/g, "_")}-${entry.regId}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      pushToast(`Downloaded pass for ${entry.fullName}`, "success");
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDownloadAllPasses() {
    if (approvedEntries.length === 0) return;
    setDownloadingAll(true);
    try {
      for (const entry of approvedEntries) {
        await handleDownloadPass(entry);
        await new Promise((r) => setTimeout(r, 250));
      }
    } finally {
      setDownloadingAll(false);
    }
  }

  const classLabel = `${assignedProgram.toUpperCase()} · Sem ${assignedSemester} · Sec ${assignedSection}`;

  return (
    <div className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 pb-10">
      <header className="sticky top-0 z-30 border-b border-[#e8e0d4] bg-[#faf8f5]/92 backdrop-blur-xl">
        <div className="mx-auto max-w-2xl px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-white p-1 ring-1 ring-orange-200 flex items-center justify-center shrink-0">
              <Image
                src="/images/brand/cs-awkum-badge.webp"
                alt="AWKUM CS Crest"
                width={32}
                height={32}
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {staffName}
                </p>
                <span className="rounded-md bg-orange-100 border border-orange-200 px-1.5 py-0.5 font-mono-code text-[10px] font-bold uppercase text-orange-700 shrink-0">
                  {role}
                </span>
              </div>
              <p className="font-mono-code text-[11px] text-slate-500 truncate">
                {classLabel}
              </p>
            </div>
          </div>

          <LogoutButton
            redirectTo="/login"
            label="Logout"
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-[#dfd7cb] bg-white px-3 text-xs font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700 transition-colors cursor-pointer shrink-0"
          />
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 pt-5 space-y-5">
        {/* Cash Ledger Summary */}
        <BlurReveal className="grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl border border-[#e7dfd4] bg-white p-3.5 shadow-xs space-y-1">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <Users className="h-3.5 w-3.5 text-orange-600 shrink-0" />
              <span>Cash Students</span>
            </div>
            <p className="font-mono-code text-xl sm:text-2xl font-extrabold text-slate-900">
              {count}
            </p>
          </div>

          <div className="rounded-2xl border border-orange-200 bg-white p-3.5 shadow-xs space-y-1">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <Banknote className="h-3.5 w-3.5 text-orange-600 shrink-0" />
              <span>Collected</span>
            </div>
            <p className="font-mono-code text-lg sm:text-2xl font-extrabold text-orange-600 truncate">
              {totalCash.toLocaleString()} <span className="text-[11px] font-bold">PKR</span>
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-white p-3.5 shadow-xs space-y-1">
            <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <Send className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>To Transfer</span>
            </div>
            <p className="font-mono-code text-lg sm:text-2xl font-extrabold text-emerald-700 truncate">
              {remainingBalance.toLocaleString()} <span className="text-[11px] font-bold">PKR</span>
            </p>
          </div>
        </BlurReveal>

        {/* Tab Switcher */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#e7dfd4] bg-white p-1.5 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab("collect")}
            className={`min-h-[44px] rounded-xl text-[11px] sm:text-sm font-bold transition-all active:scale-[0.97] cursor-pointer ${
              activeTab === "collect"
                ? "bg-orange-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            Students ({entries.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("transfer");
              if (!trAmount && remainingBalance > 0) {
                setTrAmount(String(remainingBalance));
              }
            }}
            className={`min-h-[44px] rounded-xl text-[11px] sm:text-sm font-bold transition-all active:scale-[0.97] cursor-pointer ${
              activeTab === "transfer"
                ? "bg-orange-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            Transfer ({transfers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("passes")}
            className={`min-h-[44px] rounded-xl text-[11px] sm:text-sm font-bold transition-all active:scale-[0.97] cursor-pointer ${
              activeTab === "passes"
                ? "bg-orange-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            Passes ({approvedEntries.length})
          </button>
        </div>

        {activeTab === "collect" ? (
          <>
            {lastSubmitted && (
              <div
                role="status"
                className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 space-y-1.5 shadow-sm"
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-emerald-950">
                      Submitted! <strong>{lastSubmitted.studentName}</strong>{" "}
                      recorded
                    </p>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      {feeAmount.toLocaleString()} PKR · Sent to Admin under{" "}
                      <strong>{staffName}</strong>. Once approved &amp; released,
                      download their pass in the <strong>Passes</strong> tab.
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-3xl border border-[#e7dfd4] bg-white p-5 sm:p-6 shadow-sm space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h1 className="text-lg font-extrabold text-slate-900">
                    Register Class Student
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Auto-assigned to <strong>{classLabel}</strong> · Fee{" "}
                    <strong>{feeAmount.toLocaleString()} PKR</strong>
                  </p>
                </div>
                {!cashOpen && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 border border-rose-200 px-2.5 py-1 text-[11px] font-bold text-rose-700">
                    <Lock className="h-3 w-3" />
                    Closed
                  </span>
                )}
              </div>

              {!cashOpen ? (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                  Student intake is currently paused by Admin.
                </div>
              ) : (
                <form onSubmit={handleSubmitStudent} className="space-y-4">
                  <Input
                    label="Student Full Name"
                    placeholder="e.g. Muhammad Hamza"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="Student Mobile Number"
                      type="tel"
                      inputMode="tel"
                      placeholder="03001234567"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      required
                    />
                    <Input
                      label="Student CNIC"
                      placeholder="16101-1234567-1"
                      value={cnic}
                      onChange={(e) => setCnic(formatCnicInput(e.target.value))}
                      required
                    />
                  </div>

                  <Input
                    label="Email (Optional)"
                    type="email"
                    placeholder="student@awkum.edu.pk"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />

                  <div className="rounded-2xl border border-orange-200 bg-[#faf8f5] px-4 py-3 text-xs text-slate-700 flex items-center justify-between gap-2">
                    <span>
                      Submitted under <strong>{staffName}</strong> ({classLabel})
                    </span>
                    <span className="font-mono-code font-extrabold text-orange-700 shrink-0">
                      {feeAmount.toLocaleString()} PKR
                    </span>
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 flex items-start gap-2"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={submitting}
                    className="w-full text-sm sm:text-base"
                  >
                    Register Student · {feeAmount.toLocaleString()} PKR
                  </Button>
                </form>
              )}
            </div>

            {/* Recent Entries List */}
            <div className="rounded-3xl border border-[#e7dfd4] bg-white p-5 space-y-3 shadow-xs">
              <h2 className="text-sm font-extrabold text-slate-900">
                Your Recorded Students ({entries.length})
              </h2>
              {entries.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No students recorded yet. Use the form above to submit your first entry.
                </p>
              ) : (
                <div className="divide-y divide-[#f0e9de]">
                  {entries.map((entry) => (
                    <div
                      key={entry.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          {entry.fullName}{" "}
                          <span className="font-mono-code text-[11px] text-orange-700">
                            ({entry.regId})
                          </span>
                        </p>
                        <p className="text-slate-500 font-mono-code">
                          {entry.phone}
                          {entry.cnic ? ` · ${entry.cnic}` : ""}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="inline-block rounded-full border border-[#e7dfd4] bg-[#faf8f5] px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase text-slate-700">
                          {entry.payMethod} · {entry.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : activeTab === "transfer" ? (
          <>
            {/* Transfer to Admin Tab */}
            <div className="rounded-3xl border border-[#e7dfd4] bg-white p-5 sm:p-6 shadow-sm space-y-4">
              <div>
                <h1 className="text-lg font-extrabold text-slate-900">
                  Transfer Collected Funds to Admin
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Submit end-of-day cash or online settlement to Admin. Remaining
                  unsubmitted cash balance:{" "}
                  <strong className="text-emerald-700">
                    {remainingBalance.toLocaleString()} PKR
                  </strong>
                </p>
              </div>

              {remainingBalance <= 0 ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 flex items-center gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                  <span>
                    All collected cash is either approved or pending Admin review.
                  </span>
                </div>
              ) : (
                <form onSubmit={handleSubmitTransfer} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      label="Transfer Amount (PKR)"
                      type="number"
                      min={1}
                      max={remainingBalance}
                      value={trAmount}
                      onChange={(e) => setTrAmount(e.target.value)}
                      required
                    />
                    <Select
                      label="Transfer Method"
                      value={trMethod}
                      onChange={(e) =>
                        setTrMethod(e.target.value as "cash" | "easypaisa" | "bank")
                      }
                    >
                      <option value="cash">Cash Handover to Admin</option>
                      <option value="easypaisa">Easypaisa Transfer</option>
                      <option value="bank">Bank Transfer</option>
                    </Select>
                  </div>

                  {trMethod === "cash" ? (
                    <div className="rounded-2xl border border-orange-200 bg-[#faf8f5] p-4 space-y-2.5">
                      <p className="text-xs text-slate-600">
                        Hand over cash to Admin and upload the written/signed
                        receipt provided by Admin below.
                      </p>
                      <label className="min-h-[46px] inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-orange-300 bg-white px-4 text-xs font-bold text-orange-800 cursor-pointer hover:bg-orange-50">
                        {trUploadingReceipt ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Uploading written receipt...
                          </>
                        ) : trReceiptPath ? (
                          <>
                            <FileCheck2 className="h-4 w-4 text-emerald-600" />
                            Written receipt attached (tap to replace)
                          </>
                        ) : (
                          <>
                            <Upload className="h-4 w-4" />
                            Upload Written Admin Receipt (Optional)
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          disabled={trUploadingReceipt}
                          onChange={(e) =>
                            uploadReceiptFile(
                              e.target.files?.[0],
                              setTrReceiptPath,
                              setTrUploadingReceipt,
                              setTrError
                            )
                          }
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-orange-200 bg-[#faf8f5] p-4 space-y-3">
                      {paymentAccounts
                        .filter((a) => a.method === trMethod)
                        .map((acc) => (
                          <div
                            key={acc.id}
                            className="rounded-xl border border-[#e7dfd4] bg-white p-3 text-xs flex items-start justify-between gap-2"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <p className="font-bold text-slate-900">{acc.label}</p>
                              <p className="text-slate-600">
                                {acc.account_title} ·{" "}
                                <span className="font-mono-code font-bold text-slate-900">
                                  {acc.account_number}
                                </span>
                              </p>
                              {acc.iban && (
                                <p className="font-mono-code text-[11px] text-slate-500 break-all">
                                  IBAN: {acc.iban}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copyToClipboard(acc.account_number);
                                if (ok) pushToast("Account number copied", "success");
                              }}
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-[#faf8f5] px-2.5 text-[11px] font-semibold text-slate-700 hover:border-orange-300 shrink-0 cursor-pointer active:scale-[0.97]"
                            >
                              <Copy className="h-3 w-3" />
                              Copy
                            </button>
                          </div>
                        ))}

                      <Input
                        label="Transaction / TRX ID"
                        placeholder="e.g. 9876543210"
                        value={trTrxId}
                        onChange={(e) => setTrTrxId(e.target.value)}
                        required
                      />

                      <label className="min-h-[46px] inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-orange-300 bg-white px-4 text-xs font-bold text-orange-800 cursor-pointer hover:bg-orange-50">
                        {trUploadingReceipt ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Uploading transfer receipt...
                          </>
                        ) : trReceiptPath ? (
                          <>
                            <FileCheck2 className="h-4 w-4 text-emerald-600" />
                            Transfer receipt attached (tap to replace)
                          </>
                        ) : (
                          <>
                            <Upload className="h-4 w-4" />
                            Upload Transfer Receipt Screenshot
                          </>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          disabled={trUploadingReceipt}
                          onChange={(e) =>
                            uploadReceiptFile(
                              e.target.files?.[0],
                              setTrReceiptPath,
                              setTrUploadingReceipt,
                              setTrError
                            )
                          }
                        />
                      </label>
                    </div>
                  )}

                  <Input
                    label="Notes for Admin (Optional)"
                    placeholder="e.g. 5 students Day 1 cash settlement"
                    value={trNotes}
                    onChange={(e) => setTrNotes(e.target.value)}
                  />

                  {trError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 flex items-start gap-2"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{trError}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={trSubmitting}
                    disabled={trUploadingReceipt}
                    className="w-full"
                  >
                    <Send className="h-4 w-4" />
                    Submit Settlement to Admin
                  </Button>
                </form>
              )}
            </div>

            {/* Transfer History */}
            <div className="rounded-3xl border border-[#e7dfd4] bg-white p-5 space-y-3 shadow-xs">
              <h2 className="text-sm font-extrabold text-slate-900">
                Settlement History ({transfers.length})
              </h2>
              {transfers.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No transfers submitted to Admin yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {transfers.map((t) => (
                    <div
                      key={t.id}
                      className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-extrabold text-slate-900">
                          {t.amount.toLocaleString()} PKR ·{" "}
                          <span className="uppercase">{t.transferMethod}</span>
                        </p>
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                            t.status === "approved"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : t.status === "rejected"
                                ? "border-rose-200 bg-rose-50 text-rose-700"
                                : "border-amber-200 bg-amber-50 text-amber-800"
                          }`}
                        >
                          {t.status}
                        </span>
                      </div>

                      {t.trxId && (
                        <p className="font-mono-code text-slate-600">
                          TRX: {t.trxId}
                        </p>
                      )}
                      {t.notes && <p className="text-slate-600">{t.notes}</p>}
                      {t.adminNotes && (
                        <p className="rounded-lg bg-white border border-[#e7dfd4] px-2.5 py-1.5 text-slate-700">
                          <strong>Admin Note:</strong> {t.adminNotes}
                        </p>
                      )}

                      <div className="flex flex-wrap gap-2 pt-1">
                        {t.receiptUrl ? (
                          <a
                            href={t.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white px-2.5 py-1 font-semibold text-slate-700 hover:border-orange-300"
                          >
                            Your Receipt
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        ) : t.transferMethod === "cash" ? (
                          <label className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1 font-bold text-orange-800 hover:bg-orange-100 cursor-pointer">
                            {uploadingCashReceiptId === t.id ? (
                              <>
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Uploading...
                              </>
                            ) : (
                              <>
                                <Upload className="h-3 w-3" />
                                Upload Cash Receipt (One-Time)
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              className="sr-only"
                              disabled={uploadingCashReceiptId !== null}
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                await uploadReceiptFile(
                                  file,
                                  async (path) => {
                                    const res = await fetch("/api/cr/transfers", {
                                      method: "PATCH",
                                      headers: { "Content-Type": "application/json" },
                                      body: JSON.stringify({
                                        transferId: t.id,
                                        receiptPath: path,
                                      }),
                                    });
                                    const json = (await res.json().catch(() => null)) as {
                                      ok?: boolean;
                                      error?: string;
                                    } | null;
                                    if (!res.ok || !json?.ok) {
                                      pushToast(
                                        json?.error ?? "Failed to attach receipt.",
                                        "error"
                                      );
                                      return;
                                    }
                                    pushToast("Cash receipt uploaded!", "success");
                                    router.refresh();
                                  },
                                  (busy) =>
                                    setUploadingCashReceiptId(busy ? t.id : null),
                                  setTrError
                                );
                              }}
                            />
                          </label>
                        ) : null}
                        {t.adminReceiptUrl && (
                          <a
                            href={t.adminReceiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800 hover:bg-emerald-100"
                          >
                            View Admin Return Receipt
                            <ArrowUpRight className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-3xl border border-[#e7dfd4] bg-white p-5 sm:p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                  <QrCode className="h-5 w-5 text-orange-600" />
                  Approved Student Passes ({approvedEntries.length})
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Download verified QR entry passes for your approved class students.
                </p>
              </div>

              {crPassesEnabled && approvedEntries.length > 1 && (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  loading={downloadingAll}
                  onClick={handleDownloadAllPasses}
                >
                  <Download className="h-4 w-4" />
                  Download All ({approvedEntries.length})
                </Button>
              )}
            </div>

            {!crPassesEnabled ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 flex items-start gap-3">
                <Lock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Pass Downloads Locked by Admin</p>
                  <p className="text-xs mt-0.5 text-amber-900/90">
                    You currently have{" "}
                    <strong>{approvedEntries.length}</strong> approved student(s).
                    Once Admin unlocks CR Pass Downloads, you can generate and
                    download all passes here.
                  </p>
                </div>
              </div>
            ) : approvedEntries.length === 0 ? (
              <p className="text-xs text-slate-500">
                No approved students yet. Once Admin verifies your students,
                their passes will appear here.
              </p>
            ) : (
              <div className="divide-y divide-[#f0e9de]">
                {approvedEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 text-sm truncate">
                        {entry.fullName}
                      </p>
                      <p className="font-mono-code text-slate-500">
                        {entry.phone}
                        {entry.cnic ? ` · ${entry.cnic}` : ""}
                        {entry.checkedIn ? " · CHECKED IN" : ""}
                      </p>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      loading={downloadingId === entry.id}
                      disabled={downloadingAll}
                      onClick={() => handleDownloadPass(entry)}
                      className="shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Pass
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export function CrCashDesk(props: CrCashDeskProps) {
  return (
    <MotionProvider>
      <ToastProvider>
        <CashDeskInner {...props} />
      </ToastProvider>
    </MotionProvider>
  );
}
