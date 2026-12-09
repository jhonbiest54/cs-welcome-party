"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  DollarSign,
  Download,
  Lock,
  Pencil,
  QrCode,
  XCircle,
} from "lucide-react";
import { Button, Card, Input, Modal, useToast } from "@/components/ui";
import { EditStudentModal } from "@/components/admin/EditStudentModal";
import type { Database } from "@/types/database";

type RegistrationRow = Database["public"]["Tables"]["registrations"]["Row"];

export function RegistrationDetailClient({
  reg,
  cardUrl,
  collectorName,
  accountLabel,
  crPaymentVerified = true,
  isSuperAdmin = false,
  lastEditedAt = null,
}: {
  reg: RegistrationRow;
  photoUrl?: string | null;
  receiptUrl?: string | null;
  cardUrl: string | null;
  collectorName: string | null;
  accountLabel: string | null;
  crPaymentVerified?: boolean;
  isSuperAdmin?: boolean;
  lastEditedAt?: string | null;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [approving, setApproving] = useState(false);
  const [reissuing, setReissuing] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Info & Actions Column */}
        <div className="lg:col-span-6 space-y-4">
          <Card className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-xl font-extrabold text-slate-900">
                  {reg.full_name}
                </h1>
                <p className="text-sm text-slate-600">
                  {reg.program.toUpperCase()} · Semester {reg.semester} · Section{" "}
                  {reg.section}
                </p>
                {lastEditedAt && (
                  <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10.5px] font-bold text-orange-800">
                    Updated ·{" "}
                    {new Intl.DateTimeFormat("en-PK", {
                      timeZone: "Asia/Karachi",
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(lastEditedAt))}{" "}
                    PKT
                  </p>
                )}
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="shrink-0"
                onClick={() => setEditModalOpen(true)}
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </Button>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-4">
              <div>
                <dt className="text-slate-500">Mobile</dt>
                <dd className="font-mono-code font-bold text-slate-900">
                  {reg.phone}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">CNIC</dt>
                <dd className="font-mono-code font-bold text-slate-900">
                  {reg.cnic ?? "—"}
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

            {Boolean(reg.collected_by_staff_id) &&
              !crPaymentVerified &&
              reg.status !== "approved" && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-1">
                  <p className="font-extrabold flex items-center gap-1.5 text-rose-700">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    Payment Not Verified
                  </p>
                  <p>
                    Collected by{" "}
                    <strong>{collectorName ?? "CR/GR"}</strong>. Approval is
                    locked until this CR settles the payment in{" "}
                    <Link
                      href={`/admin/cash/${reg.collected_by_staff_id}`}
                      className="underline font-bold text-rose-800"
                    >
                      Cash Ledger
                    </Link>
                    .
                  </p>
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
                disabled={
                  Boolean(reg.collected_by_staff_id) &&
                  !crPaymentVerified &&
                  reg.status !== "approved"
                }
                onClick={handleApprove}
              >
                {Boolean(reg.collected_by_staff_id) &&
                !crPaymentVerified &&
                reg.status !== "approved" ? (
                  <>
                    <Lock className="h-4 w-4" />
                    Approval Locked · Payment Not Verified
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    {reg.status === "approved"
                      ? "Regenerate Approved Pass"
                      : "Approve & Generate Pass"}
                  </>
                )}
              </Button>

              <div className={`grid gap-2.5 ${isSuperAdmin ? "grid-cols-2" : "grid-cols-1"}`}>
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => setReasonModal("reject")}
                >
                  <XCircle className="h-4 w-4 text-rose-600" />
                  Reject
                </Button>
                {isSuperAdmin && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    onClick={() => setFeeModalOpen(true)}
                  >
                    <DollarSign className="h-4 w-4" />
                    Override Fee
                  </Button>
                )}
              </div>

              {reg.status === "approved" && (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  className="w-full"
                  loading={reissuing}
                  onClick={handleReissue}
                >
                  <QrCode className="h-4 w-4" />
                  Reissue QR Pass
                </Button>
              )}
            </div>
          </Card>
        </div>

        {/* Generated Official Pass Card Preview & Download */}
        <div className="lg:col-span-6">
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Official Entry Pass Card
              </p>
              {reg.status === "approved" && (
                <a
                  href={`/api/admin/passes/zip?registrationId=${reg.id}`}
                  download={`${reg.full_name.replace(/[^a-zA-Z0-9_-]+/g, "_")}-${reg.reg_id}.png`}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-500 px-3.5 text-xs font-bold text-white transition-all active:scale-[0.97]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PNG
                </a>
              )}
            </div>

            {cardUrl ? (
              <a
                href={cardUrl}
                target="_blank"
                rel="noreferrer"
                className="block rounded-2xl overflow-hidden border border-[#e7dfd4] bg-[#0a0f1c]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={cardUrl}
                  alt={`Entry pass for ${reg.full_name}`}
                  className="w-full max-h-[520px] object-contain mx-auto"
                />
              </a>
            ) : (
              <div className="h-64 rounded-2xl border border-dashed border-[#dfd7cb] bg-[#faf8f5] flex flex-col items-center justify-center p-6 text-center space-y-2">
                <QrCode className="h-8 w-8 text-slate-400" />
                <p className="text-sm font-bold text-slate-700">
                  Pass Not Generated Yet
                </p>
                <p className="text-xs text-slate-500 max-w-xs">
                  Click <strong>Approve &amp; Generate Pass</strong> to issue
                  this student&apos;s cryptographic QR entry pass.
                </p>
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

      <EditStudentModal
        student={{
          id: reg.id,
          regId: reg.reg_id,
          fullName: reg.full_name,
          program: reg.program,
          semester: reg.semester,
          section: reg.section as "A" | "B" | "C",
          phone: reg.phone,
          cnic: reg.cnic,
          email: reg.email,
          status: reg.status,
        }}
        open={editModalOpen}
        mode="admin"
        onClose={() => setEditModalOpen(false)}
        onSaved={() => {
          router.refresh();
        }}
      />
    </div>
  );
}
