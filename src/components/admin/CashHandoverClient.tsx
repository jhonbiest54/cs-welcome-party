"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { m } from "framer-motion";
import {
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  FileCheck2,
  Loader2,
  Plus,
  Send,
  Upload,
  XCircle,
} from "lucide-react";
import { Button, Card, Input, Modal, useToast } from "@/components/ui";
import { compressImageClient } from "@/lib/client/compress-image";

export interface CrCashSummaryItem {
  userId: string;
  fullName: string;
  role: "cr" | "gr";
  classLabel: string;
  totalStudents: number;
  photoReadyPendingIds: string[];
  collected: number;
  handedOver: number;
  outstanding: number;
}

export interface AdminCrTransferItem {
  id: string;
  crStaffId: string;
  crName: string;
  amount: number;
  transferMethod: "cash" | "easypaisa" | "bank";
  trxId: string | null;
  notes: string | null;
  status: "pending" | "approved" | "rejected";
  adminNotes: string | null;
  createdAt: string;
  receiptUrl: string | null;
  adminReceiptUrl: string | null;
  pendingStudents: Array<{
    id: string;
    fullName: string;
    phone: string;
    cnic: string | null;
    amount: number;
  }>;
}

export function CashHandoverClient({
  rows,
  recentHandovers,
  transfers,
  initialCrPassesEnabled,
}: {
  rows: CrCashSummaryItem[];
  recentHandovers: Array<{
    id: string;
    crName: string;
    amount: number;
    notes: string | null;
    handedOverAt: string;
  }>;
  transfers: AdminCrTransferItem[];
  initialCrPassesEnabled: boolean;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [crPassesEnabled, setCrPassesEnabled] = useState(
    initialCrPassesEnabled
  );
  const [togglingPasses, setTogglingPasses] = useState(false);

  const [modalCr, setModalCr] = useState<CrCashSummaryItem | null>(null);
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [approvingCrId, setApprovingCrId] = useState<string | null>(null);

  // CR Transfer review modal
  const [reviewTransfer, setReviewTransfer] =
    useState<AdminCrTransferItem | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");
  const [adminReceiptPath, setAdminReceiptPath] = useState<string | null>(null);
  const [uploadingAdminReceipt, setUploadingAdminReceipt] = useState(false);
  const [reviewingTransfer, setReviewingTransfer] = useState<
    "approve" | "reject" | null
  >(null);

  const [activeTab, setActiveTab] = useState<
    "cards" | "settlements" | "handovers"
  >("cards");

  async function handleRecordHandover(e: FormEvent) {
    e.preventDefault();
    if (!modalCr) return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/cash-handovers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          crGrStaffId: modalCr.userId,
          amount: Number(amount),
          notes,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Could not record cash handover.", "error");
        return;
      }
      pushToast(`Recorded ${amount} PKR from ${modalCr.fullName}.`, "success");
      setModalCr(null);
      setAmount("");
      setNotes("");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleBatchApproveCr(row: CrCashSummaryItem) {
    if (row.photoReadyPendingIds.length === 0) return;
    setApprovingCrId(row.userId);
    try {
      let approved = 0;
      for (let i = 0; i < row.photoReadyPendingIds.length; i += 8) {
        const chunk = row.photoReadyPendingIds.slice(i, i + 8);
        const res = await fetch("/api/admin/approve-batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: chunk }),
        });
        const json = (await res.json().catch(() => null)) as {
          succeeded?: string[];
        } | null;
        approved += json?.succeeded?.length ?? 0;
      }
      pushToast(
        `Approved ${approved} cash students for ${row.fullName}.`,
        "success"
      );
      router.refresh();
    } finally {
      setApprovingCrId(null);
    }
  }

  async function handleAdminReceiptUpload(file: File | undefined) {
    if (!file) return;
    setUploadingAdminReceipt(true);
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
        pushToast(json?.error ?? "Admin receipt upload failed.", "error");
        return;
      }
      setAdminReceiptPath(json.path);
      pushToast("Admin return receipt attached", "success");
    } finally {
      setUploadingAdminReceipt(false);
    }
  }

  async function handleReviewTransfer(decision: "approve" | "reject") {
    if (!reviewTransfer) return;
    setReviewingTransfer(decision);
    try {
      const res = await fetch("/api/admin/cr-transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transferId: reviewTransfer.id,
          decision,
          adminNotes: reviewNotes.trim() || null,
          adminReceiptPath,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        approvedStudentsCount?: number;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Transfer review failed.", "error");
        return;
      }
      pushToast(
        decision === "approve"
          ? `Approved ${reviewTransfer.amount.toLocaleString()} PKR from ${reviewTransfer.crName}${json.approvedStudentsCount ? ` & approved ${json.approvedStudentsCount} student(s)` : ""}.`
          : `Rejected transfer from ${reviewTransfer.crName}.`,
        "success"
      );
      setReviewTransfer(null);
      setReviewNotes("");
      setAdminReceiptPath(null);
      router.refresh();
    } finally {
      setReviewingTransfer(null);
    }
  }

  async function handleToggleCrPasses() {
    const next = !crPassesEnabled;
    setTogglingPasses(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_cr_passes", enabled: next }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Failed to update CR pass release.", "error");
        return;
      }
      setCrPassesEnabled(next);
      pushToast(
        next
          ? "CR Pass downloads unlocked for all CR portals!"
          : "CR Pass downloads locked.",
        "success"
      );
      router.refresh();
    } finally {
      setTogglingPasses(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            CR Cash Handover &amp; Settlement Ledger
          </h1>
          <p className="text-sm text-slate-600">
            Track collected cash vs handed over amounts per CR, approve CR
            settlements with return receipts, and verify CR students.
          </p>
        </div>

        <Button
          type="button"
          size="md"
          variant={crPassesEnabled ? "secondary" : "primary"}
          loading={togglingPasses}
          onClick={handleToggleCrPasses}
          className="shrink-0"
        >
          <CheckCircle2 className="h-4 w-4" />
          {crPassesEnabled ? "CR Passes: Unlocked" : "Unlock CR Passes"}
        </Button>
      </div>

      {/* 3-Tab Switcher */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#e7dfd4] bg-white p-1.5 shadow-xs">
        {(
          [
            { id: "cards", label: `CR Cards (${rows.length})` },
            { id: "settlements", label: `Settlements (${transfers.length})` },
            { id: "handovers", label: `Handovers (${recentHandovers.length})` },
          ] as const
        ).map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`relative min-h-[44px] rounded-xl text-[11px] sm:text-sm font-bold transition-colors active:scale-[0.97] cursor-pointer ${
                active ? "text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {active && (
                <m.span
                  layoutId="cash-tab-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-xl bg-orange-600 shadow-sm"
                />
              )}
              <span className="relative z-10 px-2 truncate block">
                {t.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* CR-Submitted Settlements */}
      {activeTab === "settlements" && (
      <Card className="p-5 space-y-4">
        <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
          <Send className="h-4 w-4 text-orange-600" />
          CR Submitted Transfers ({transfers.length})
        </h2>
        {transfers.length === 0 ? (
          <p className="text-xs text-slate-500">
            No CR settlement transfers submitted yet.
          </p>
        ) : (
          <div className="space-y-3">
            {transfers.map((t) => (
              <div
                key={t.id}
                className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-extrabold text-slate-900">
                      {t.crName} · {t.amount.toLocaleString()} PKR
                    </p>
                    <span className="rounded-md border border-[#dfd7cb] bg-white px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase text-slate-700">
                      {t.transferMethod}
                    </span>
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
                    <p className="font-mono-code text-slate-600">TRX: {t.trxId}</p>
                  )}
                  {t.notes && <p className="text-slate-600">CR Note: {t.notes}</p>}
                  {t.adminNotes && (
                    <p className="text-slate-700">
                      <strong>Admin Note:</strong> {t.adminNotes}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {t.receiptUrl && (
                      <a
                        href={t.receiptUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white px-2.5 py-1 font-semibold text-slate-700 hover:border-orange-300"
                      >
                        View CR Receipt
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    )}
                    {t.adminReceiptUrl && (
                      <a
                        href={t.adminReceiptUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800"
                      >
                        Admin Return Receipt
                        <ArrowUpRight className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </div>

                {t.status === "pending" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setReviewTransfer(t);
                      setReviewNotes("");
                      setAdminReceiptPath(null);
                    }}
                  >
                    Review &amp; Upload Receipt
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
      )}

      {/* Per-CR Reconciliation Cards */}
      {activeTab === "cards" && (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {rows.map((r) => (
          <Card key={r.userId} className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <Link
                href={`/admin/cash/${r.userId}`}
                className="group min-w-0 flex-1"
              >
                <p className="font-bold text-slate-900 group-hover:text-orange-700 transition-colors inline-flex items-center gap-1">
                  {r.fullName}
                  <ArrowUpRight className="h-3.5 w-3.5 text-orange-600" />
                </p>
                <p className="text-xs text-slate-500">
                  {r.role.toUpperCase()} · {r.classLabel} · {r.totalStudents}{" "}
                  students
                </p>
              </Link>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${
                  r.outstanding > 0
                    ? "border-orange-200 bg-orange-50 text-orange-800"
                    : "border-emerald-200 bg-emerald-50 text-emerald-800"
                }`}
              >
                {r.outstanding > 0 ? "Cash Due" : "Settled"}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 text-xs">
              <div>
                <p className="text-slate-500">Collected</p>
                <p className="font-extrabold text-slate-900">
                  {r.collected.toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Handed Over</p>
                <p className="font-extrabold text-emerald-700">
                  {r.handedOver.toLocaleString()}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Outstanding</p>
                <p className="font-extrabold text-orange-700">
                  {r.outstanding.toLocaleString()}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <Link
                href={`/admin/cash/${r.userId}`}
                className="min-h-[42px] inline-flex items-center justify-center gap-1 rounded-xl border border-orange-300 bg-orange-50 hover:bg-orange-100 px-2.5 text-xs font-bold text-orange-800 transition-all active:scale-[0.97] whitespace-nowrap"
              >
                Students ({r.totalStudents})
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              </Link>

              <Button
                type="button"
                variant="primary"
                size="sm"
                className="px-2.5 text-xs whitespace-nowrap"
                disabled={r.outstanding <= 0}
                onClick={() => {
                  if (r.outstanding <= 0) return;
                  setModalCr(r);
                  setAmount(String(r.outstanding));
                  setNotes("");
                }}
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                {r.outstanding <= 0 ? "Settled" : "Cash"}
              </Button>

              {r.photoReadyPendingIds.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="col-span-2 sm:col-span-1 px-2.5 text-xs whitespace-nowrap"
                  loading={approvingCrId === r.userId}
                  onClick={() => handleBatchApproveCr(r)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  Approve ({r.photoReadyPendingIds.length})
                </Button>
              )}
            </div>
          </Card>
        ))}

        {rows.length === 0 && (
          <Card className="p-6 text-sm text-slate-500 md:col-span-2">
            No CR accounts found yet.
          </Card>
        )}
      </div>
      )}

      {/* Recent Handover History */}
      {activeTab === "handovers" && (
      <Card className="p-5 space-y-3">
        <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
          <Banknote className="h-4 w-4 text-orange-600" />
          Recent Cash Handovers
        </h2>
        {recentHandovers.length === 0 ? (
          <p className="text-xs text-slate-500">No cash handovers recorded yet.</p>
        ) : (
          <div className="divide-y divide-[#ede4d8] text-sm">
            {recentHandovers.map((h) => (
              <div
                key={h.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <p className="font-semibold text-slate-900">{h.crName}</p>
                  {h.notes && <p className="text-xs text-slate-500">{h.notes}</p>}
                </div>
                <div className="text-right">
                  <p className="font-extrabold text-emerald-700">
                    +{h.amount.toLocaleString()} PKR
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {new Date(h.handedOverAt).toLocaleString()}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      )}

      {/* Manual Handover Modal */}
      <Modal
        open={modalCr !== null}
        onClose={() => setModalCr(null)}
        title={`Record Cash Received — ${modalCr?.fullName ?? ""}`}
      >
        <form onSubmit={handleRecordHandover} className="space-y-4">
          <Input
            label={`Amount Received (Max ${modalCr?.outstanding.toLocaleString() ?? 0} PKR)`}
            type="number"
            min={1}
            max={modalCr?.outstanding ?? 1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
          <Input
            label="Notes (Optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Received in CS Staff Room"
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            loading={saving}
          >
            Save Cash Handover
          </Button>
        </form>
      </Modal>

      {/* CR Transfer Review Modal */}
      <Modal
        open={reviewTransfer !== null}
        onClose={() => setReviewTransfer(null)}
        title={`Review Settlement — ${reviewTransfer?.crName ?? ""}`}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] p-3 text-xs space-y-1">
            <p className="font-bold text-slate-900">
              {reviewTransfer?.amount.toLocaleString()} PKR via{" "}
              {reviewTransfer?.transferMethod.toUpperCase()}
            </p>
            {reviewTransfer?.trxId && (
              <p className="font-mono-code text-slate-600">
                TRX: {reviewTransfer.trxId}
              </p>
            )}
            {reviewTransfer?.notes && (
              <p className="text-slate-600">{reviewTransfer.notes}</p>
            )}
          </div>

          {reviewTransfer && reviewTransfer.pendingStudents.length > 0 && (
            <div className="rounded-xl border border-orange-200 bg-orange-50/60 p-3 space-y-2 text-xs">
              <p className="font-bold text-orange-900">
                Pending Students Under {reviewTransfer.crName} (
                {reviewTransfer.pendingStudents.length}) — auto-approved with
                settlement:
              </p>
              <div className="max-h-36 overflow-y-auto no-scrollbar space-y-1.5 pr-1">
                {reviewTransfer.pendingStudents.map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 border border-orange-100"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        {st.fullName}
                      </p>
                      <p className="font-mono-code text-[11px] text-slate-500">
                        {st.phone}
                        {st.cnic ? ` · ${st.cnic}` : ""}
                      </p>
                    </div>
                    <span className="font-mono-code font-bold text-orange-700 shrink-0">
                      {st.amount.toLocaleString()} PKR
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <Input
            label="Admin Notes / Return Reference (Optional)"
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
            placeholder="e.g. Verified & received in CS office"
          />

          <div className="space-y-1.5">
            <span className="text-sm font-semibold text-slate-800 block">
              Upload Admin Return / Signed Receipt (Optional)
            </span>
            <label className="min-h-[44px] inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-orange-300 bg-white px-4 text-xs font-bold text-orange-800 cursor-pointer hover:bg-orange-50">
              {uploadingAdminReceipt ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Uploading...
                </>
              ) : adminReceiptPath ? (
                <>
                  <FileCheck2 className="h-4 w-4 text-emerald-600" />
                  Return receipt attached (tap to replace)
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" />
                  Upload Return Receipt Image
                </>
              )}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={uploadingAdminReceipt}
                onChange={(e) => handleAdminReceiptUpload(e.target.files?.[0])}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={reviewingTransfer !== null || uploadingAdminReceipt}
              loading={reviewingTransfer === "reject"}
              onClick={() => handleReviewTransfer("reject")}
            >
              <XCircle className="h-4 w-4 text-rose-600" />
              Reject
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={reviewingTransfer !== null || uploadingAdminReceipt}
              loading={reviewingTransfer === "approve"}
              onClick={() => handleReviewTransfer("approve")}
            >
              <CheckCircle2 className="h-4 w-4" />
              Approve Settlement
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
