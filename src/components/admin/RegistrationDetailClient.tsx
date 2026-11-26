"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CameraOff,
  CheckCircle2,
  DollarSign,
  QrCode,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { Button, Card, Input, Modal, useToast } from "@/components/ui";
import type { Database } from "@/types/database";

type RegistrationRow = Database["public"]["Tables"]["registrations"]["Row"];

export function RegistrationDetailClient({
  reg,
  photoUrl,
  receiptUrl,
  cardUrl,
  collectorName,
  accountLabel,
}: {
  reg: RegistrationRow;
  photoUrl: string | null;
  receiptUrl: string | null;
  cardUrl: string | null;
  collectorName: string | null;
  accountLabel: string | null;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [mobileTab, setMobileTab] = useState<"info" | "photo" | "receipt">(
    "info"
  );
  const [approving, setApproving] = useState(false);
  const [reissuing, setReissuing] = useState(false);

  const [reasonModal, setReasonModal] = useState<"reject" | "resubmit" | null>(
    null
  );
  const [reasonText, setReasonText] = useState("");
  const [reasonSubmitting, setReasonSubmitting] = useState(false);

  const [feeModalOpen, setFeeModalOpen] = useState(false);
  const [newAmount, setNewAmount] = useState(String(reg.amount));
  const [feeReason, setFeeReason] = useState("");
  const [feeSubmitting, setFeeSubmitting] = useState(false);

  async function handleApprove() {
    setApproving(true);
    try {
      const res = await fetch("/api/admin/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: reg.id }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Approval failed.", "error");
        return;
      }
      pushToast("Registration approved & PNG pass generated!", "success");
      router.refresh();
    } finally {
      setApproving(false);
    }
  }

  async function handleReissue() {
    setReissuing(true);
    try {
      const res = await fetch("/api/admin/registration-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reissue_qr", id: reg.id }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Failed to reissue QR.", "error");
        return;
      }
      pushToast("QR salt rotated and new pass card generated!", "success");
      router.refresh();
    } finally {
      setReissuing(false);
    }
  }

  async function handleReasonSubmit() {
    if (!reasonModal) return;
    setReasonSubmitting(true);
    try {
      const res = await fetch("/api/admin/registration-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: reasonModal,
          id: reg.id,
          reason: reasonText,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Action failed.", "error");
        return;
      }
      pushToast(
        reasonModal === "reject"
          ? "Registration rejected."
          : "Resubmission requested.",
        "success"
      );
      setReasonModal(null);
      setReasonText("");
      router.refresh();
    } finally {
      setReasonSubmitting(false);
    }
  }

  async function handleFeeOverride() {
    setFeeSubmitting(true);
    try {
      const res = await fetch("/api/admin/registration-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "override_fee",
          id: reg.id,
          newAmount: Number(newAmount),
          reason: feeReason,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string }
        | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Fee override failed.", "error");
        return;
      }
      pushToast("Fee amount updated and logged in audit_log.", "success");
      setFeeModalOpen(false);
      setFeeReason("");
      router.refresh();
    } finally {
      setFeeSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/admin/registrations"
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#dfd7cb] bg-white px-3.5 text-sm font-semibold text-slate-700 hover:border-orange-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Queue
        </Link>

        <span className="rounded-full border border-orange-200 bg-orange-50 px-3 py-1 font-mono-code text-xs font-bold uppercase text-orange-800">
          {reg.reg_id} · {reg.status}
        </span>
      </div>

      {reg.duplicate_warning && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 flex items-start gap-3 text-sm text-rose-900">
          <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Potential Double-Payment Warning</p>
            <p className="text-xs mt-0.5">
              Another non-rejected registration exists with the same normalized
              name, program, semester, and section. Verify before approving.
            </p>
          </div>
        </div>
      )}

      {!reg.photo_path && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3 text-sm text-amber-950">
          <CameraOff className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Portrait Photo Missing</p>
            <p className="text-xs mt-0.5">
              Approval is blocked until the student uploads their portrait photo
              on <code className="font-mono-code font-bold">/status</code>.
            </p>
          </div>
        </div>
      )}

      {/* Mobile Tab Switcher */}
      <div className="lg:hidden grid grid-cols-3 gap-2 rounded-2xl border border-[#e7dfd4] bg-white p-1.5">
        {(["info", "photo", "receipt"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setMobileTab(tab)}
            className={`min-h-[40px] rounded-xl text-xs font-bold uppercase ${
              mobileTab === tab
                ? "bg-orange-600 text-white"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Info & Actions Column */}
        <div
          className={`lg:col-span-5 space-y-4 ${
            mobileTab !== "info" ? "hidden lg:block" : ""
          }`}
        >
          <Card className="p-5 space-y-4">
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">
                {reg.full_name}
              </h1>
              <p className="text-sm text-slate-600">
                {reg.program.toUpperCase()} · Semester {reg.semester} · Section{" "}
                {reg.section}
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-4">
              <div>
                <dt className="text-slate-500">Mobile</dt>
                <dd className="font-mono-code font-bold text-slate-900">
                  {reg.phone}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Fee Amount</dt>
                <dd className="font-bold text-slate-900">
                  {reg.amount.toLocaleString()} PKR
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Payment Method</dt>
                <dd className="font-bold uppercase text-slate-900">
                  {reg.pay_method}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">
                  {reg.pay_method === "cash" ? "Collected By" : "Account"}
                </dt>
                <dd className="font-semibold text-slate-900">
                  {reg.pay_method === "cash"
                    ? collectorName ?? "CR/GR"
                    : accountLabel ?? "—"}
                </dd>
              </div>
              {reg.pay_method !== "cash" && (
                <>
                  <div>
                    <dt className="text-slate-500">TRX ID</dt>
                    <dd className="font-mono-code font-bold text-slate-900">
                      {reg.trx_id ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Sender (Last 4)</dt>
                    <dd className="font-semibold text-slate-900">
                      {reg.payer_name ?? "—"} ({reg.payer_ref ?? "—"})
                    </dd>
                  </div>
                </>
              )}
            </dl>

            {reg.reject_reason && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                <span className="font-bold">Reason / Feedback:</span>{" "}
                {reg.reject_reason}
              </div>
            )}

            {/* Action Buttons */}
            <div className="space-y-2.5 pt-2">
              <Button
                type="button"
                variant="primary"
                size="lg"
                className="w-full"
                loading={approving}
                disabled={!reg.photo_path}
                onClick={handleApprove}
              >
                <CheckCircle2 className="h-4 w-4" />
                {reg.status === "approved"
                  ? "Regenerate Approved Pass"
                  : "Approve & Generate Pass"}
              </Button>

              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setReasonModal("resubmit")}
                >
                  <RefreshCw className="h-4 w-4" />
                  Resubmit
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setReasonModal("reject")}
                >
                  <XCircle className="h-4 w-4 text-rose-600" />
                  Reject
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setFeeModalOpen(true)}
                >
                  <DollarSign className="h-4 w-4" />
                  Override Fee
                </Button>
                {reg.status === "approved" && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    loading={reissuing}
                    onClick={handleReissue}
                  >
                    <QrCode className="h-4 w-4" />
                    Reissue QR
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>

        {/* Side-by-side Photo & Receipt Comparison Pane */}
        <div className="lg:col-span-7 grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card
            className={`p-4 space-y-3 ${
              mobileTab !== "photo" ? "hidden lg:block" : ""
            }`}
          >
            <p className="text-xs font-bold uppercase text-slate-600">
              Student Portrait
            </p>
            {photoUrl ? (
              <a
                href={photoUrl}
                target="_blank"
                rel="noreferrer"
                className="block rounded-2xl overflow-hidden border border-[#e7dfd4] bg-[#faf8f5]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photoUrl}
                  alt={`Portrait of ${reg.full_name}`}
                  className="w-full max-h-[420px] object-contain"
                />
              </a>
            ) : (
              <div className="h-56 rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 flex items-center justify-center text-xs font-semibold text-amber-800">
                Portrait not uploaded yet
              </div>
            )}

            {cardUrl && (
              <a
                href={cardUrl}
                target="_blank"
                rel="noreferrer"
                className="min-h-[40px] w-full inline-flex items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-bold text-emerald-800"
              >
                View Generated 800×1200 Pass Card
              </a>
            )}
          </Card>

          <Card
            className={`p-4 space-y-3 ${
              mobileTab !== "receipt" ? "hidden lg:block" : ""
            }`}
          >
            <p className="text-xs font-bold uppercase text-slate-600">
              Payment Receipt
            </p>
            {receiptUrl ? (
              <a
                href={receiptUrl}
                target="_blank"
                rel="noreferrer"
                className="block rounded-2xl overflow-hidden border border-[#e7dfd4] bg-[#faf8f5]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={receiptUrl}
                  alt={`Payment receipt for ${reg.reg_id}`}
                  className="w-full max-h-[420px] object-contain"
                />
              </a>
            ) : (
              <div className="h-56 rounded-2xl border border-dashed border-slate-300 bg-[#faf8f5] flex items-center justify-center text-xs font-semibold text-slate-500">
                {reg.pay_method === "cash"
                  ? "Cash collection — no online receipt"
                  : "No receipt image found"}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Reject / Resubmit Modal */}
      <Modal
        open={reasonModal !== null}
        onClose={() => setReasonModal(null)}
        title={
          reasonModal === "reject"
            ? "Reject Registration"
            : "Request Resubmission"
        }
      >
        <div className="space-y-4">
          <Input
            label="Reason (shown to student on /status)"
            value={reasonText}
            onChange={(e) => setReasonText(e.target.value)}
            placeholder="e.g. Receipt screenshot is cropped, TRX ID not visible"
            required
          />
          <Button
            type="button"
            variant="primary"
            size="lg"
            className="w-full"
            loading={reasonSubmitting}
            disabled={reasonText.trim().length < 3}
            onClick={handleReasonSubmit}
          >
            Confirm{" "}
            {reasonModal === "reject" ? "Rejection" : "Resubmit Request"}
          </Button>
        </div>
      </Modal>

      {/* Override Fee Modal */}
      <Modal
        open={feeModalOpen}
        onClose={() => setFeeModalOpen(false)}
        title="Override Fee Amount"
      >
        <div className="space-y-4">
          <Input
            label="New Fee Amount (PKR)"
            type="number"
            value={newAmount}
            onChange={(e) => setNewAmount(e.target.value)}
            required
          />
          <Input
            label="Mandatory Reason (logged in audit_log)"
            value={feeReason}
            onChange={(e) => setFeeReason(e.target.value)}
            placeholder="e.g. Scholarship / CR waiver approved by HOD"
            required
          />
          <Button
            type="button"
            variant="primary"
            size="lg"
            className="w-full"
            loading={feeSubmitting}
            disabled={feeReason.trim().length < 3}
            onClick={handleFeeOverride}
          >
            Save Fee Override
          </Button>
        </div>
      </Modal>
    </div>
  );
}
