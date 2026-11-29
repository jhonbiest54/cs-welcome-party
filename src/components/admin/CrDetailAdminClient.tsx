"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Button, Card, Input, Modal, useToast } from "@/components/ui";
import type { RegStatus } from "@/types/database";

interface CrStudentRow {
  id: string;
  regId: string;
  fullName: string;
  phone: string;
  cnic: string | null;
  email: string | null;
  amount: number;
  status: RegStatus;
  rejectReason: string | null;
  createdAt: string;
}

const STATUS_BADGE: Record<RegStatus, string> = {
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  approved: "border-emerald-200 bg-emerald-50 text-emerald-800",
  resubmit: "border-orange-300 bg-orange-50 text-orange-800",
  rejected: "border-rose-200 bg-rose-50 text-rose-800",
};

export function CrDetailAdminClient({
  cr,
  students,
}: {
  cr: {
    userId: string;
    fullName: string;
    role: "cr" | "gr";
    email: string;
    phone: string | null;
    classLabel: string;
    totalCollected: number;
    totalHandedOver: number;
    outstanding: number;
  };
  students: CrStudentRow[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [rows, setRows] = useState<CrStudentRow[]>(students);
  const [filter, setFilter] = useState<"all" | RegStatus>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [batchApproving, setBatchApproving] = useState(false);

  const [rejectRow, setRejectRow] = useState<CrStudentRow | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);

  const pendingIds = useMemo(
    () => rows.filter((r) => r.status === "pending").map((r) => r.id),
    [rows]
  );

  const filtered = useMemo(
    () => (filter === "all" ? rows : rows.filter((r) => r.status === filter)),
    [rows, filter]
  );

  async function handleApproveOne(row: CrStudentRow) {
    setBusyId(row.id);
    try {
      const res = await fetch("/api/admin/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ registrationId: row.id }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Approval failed.", "error");
        return;
      }

      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, status: "approved" } : r))
      );
      pushToast(`Approved & generated pass for ${row.fullName}.`, "success");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectSubmit() {
    if (!rejectRow || rejectReason.trim().length < 3) {
      pushToast("Enter a short rejection reason.", "error");
      return;
    }
    setRejecting(true);
    try {
      const res = await fetch("/api/admin/registration-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registrationId: rejectRow.id,
          action: "reject",
          reason: rejectReason.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Rejection failed.", "error");
        return;
      }

      setRows((prev) =>
        prev.map((r) =>
          r.id === rejectRow.id
            ? { ...r, status: "rejected", rejectReason: rejectReason.trim() }
            : r
        )
      );
      pushToast(`Rejected ${rejectRow.fullName}.`, "success");
      setRejectRow(null);
      setRejectReason("");
      router.refresh();
    } finally {
      setRejecting(false);
    }
  }

  async function handleBatchApproveAll() {
    if (pendingIds.length === 0) return;
    setBatchApproving(true);
    try {
      let approved = 0;
      for (let i = 0; i < pendingIds.length; i += 8) {
        const chunk = pendingIds.slice(i, i + 8);
        const res = await fetch("/api/admin/approve-batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: chunk }),
        });
        const json = (await res.json().catch(() => null)) as {
          succeeded?: string[];
        } | null;
        if (json?.succeeded) {
          approved += json.succeeded.length;
          const okSet = new Set(json.succeeded);
          setRows((prev) =>
            prev.map((r) => (okSet.has(r.id) ? { ...r, status: "approved" } : r))
          );
        }
      }
      pushToast(
        `Approved ${approved} pending students for ${cr.fullName}.`,
        "success"
      );
      router.refresh();
    } finally {
      setBatchApproving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/admin/cash"
          className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#dfd7cb] bg-white px-3.5 text-sm font-semibold text-slate-700 hover:border-orange-300 transition-all active:scale-[0.97]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to CR Cards
        </Link>

        {pendingIds.length > 0 && (
          <Button
            type="button"
            variant="primary"
            size="md"
            loading={batchApproving}
            onClick={handleBatchApproveAll}
          >
            <CheckCircle2 className="h-4 w-4" />
            Approve All Pending ({pendingIds.length})
          </Button>
        )}
      </div>

      {/* CR Header Summary Card */}
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold text-slate-900">
                {cr.fullName}
              </h1>
              <span className="rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 font-mono-code text-[11px] font-bold uppercase text-orange-700">
                {cr.role}
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {cr.classLabel} · {cr.email}
              {cr.phone ? ` · ${cr.phone}` : ""}
            </p>
          </div>
          <span className="rounded-full border border-[#e7dfd4] bg-[#faf8f5] px-3 py-1 font-mono-code text-xs font-bold text-slate-700">
            {rows.length} Total Students
          </span>
        </div>

        <div className="grid grid-cols-3 gap-3 rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3.5 text-xs">
          <div>
            <p className="text-slate-500">Collected</p>
            <p className="font-mono-code text-base font-extrabold text-slate-900">
              {cr.totalCollected.toLocaleString()} PKR
            </p>
          </div>
          <div>
            <p className="text-slate-500">Handed Over</p>
            <p className="font-mono-code text-base font-extrabold text-emerald-700">
              {cr.totalHandedOver.toLocaleString()} PKR
            </p>
          </div>
          <div>
            <p className="text-slate-500">Outstanding</p>
            <p className="font-mono-code text-base font-extrabold text-orange-700">
              {cr.outstanding.toLocaleString()} PKR
            </p>
          </div>
        </div>
      </Card>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {(["all", "pending", "approved", "rejected"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`min-h-[40px] rounded-xl border px-3.5 text-xs font-bold uppercase transition-all active:scale-[0.97] cursor-pointer ${
              filter === tab
                ? "border-orange-500 bg-orange-600 text-white"
                : "border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Student Verification List */}
      <div className="space-y-3">
        {filtered.map((s) => (
          <Card
            key={s.id}
            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-bold text-slate-900">{s.fullName}</p>
                <span className="font-mono-code text-xs text-slate-500">
                  {s.regId}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[s.status]}`}
                >
                  {s.status}
                </span>
              </div>
              <p className="font-mono-code text-xs text-slate-600">
                {s.phone}
                {s.cnic ? ` · CNIC: ${s.cnic}` : ""} ·{" "}
                <strong className="text-slate-900">
                  {s.amount.toLocaleString()} PKR
                </strong>
              </p>
              {s.rejectReason && (
                <p className="text-xs text-rose-700">
                  Reason: {s.rejectReason}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {s.status !== "approved" && (
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  loading={busyId === s.id}
                  disabled={busyId !== null}
                  onClick={() => handleApproveOne(s)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve &amp; Issue Pass
                </Button>
              )}
              {s.status !== "rejected" && s.status !== "approved" && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busyId !== null}
                  onClick={() => {
                    setRejectRow(s);
                    setRejectReason("");
                  }}
                >
                  <XCircle className="h-3.5 w-3.5 text-rose-600" />
                  Reject
                </Button>
              )}
              <Link
                href={`/admin/registrations/${s.id}`}
                className="min-h-[40px] inline-flex items-center gap-1 rounded-xl border border-[#dfd7cb] bg-white px-3 text-xs font-semibold text-slate-700 hover:border-orange-300 transition-all active:scale-[0.97]"
              >
                Details
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </Card>
        ))}

        {filtered.length === 0 && (
          <Card className="p-6 text-sm text-slate-500">
            No students found in this filter for {cr.fullName}.
          </Card>
        )}
      </div>

      <Modal
        open={rejectRow !== null}
        onClose={() => setRejectRow(null)}
        title={`Reject — ${rejectRow?.fullName ?? ""}`}
      >
        <div className="space-y-4">
          <Input
            label="Reason for Rejection"
            placeholder="e.g. Duplicate entry or fee not received"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            required
          />
          <Button
            type="button"
            variant="danger"
            size="lg"
            className="w-full"
            loading={rejecting}
            onClick={handleRejectSubmit}
          >
            Confirm Reject
          </Button>
        </div>
      </Modal>
    </div>
  );
}
