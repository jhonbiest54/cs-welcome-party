"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CheckCircle2, Plus } from "lucide-react";
import { Button, Card, Input, Modal, useToast } from "@/components/ui";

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

export function CashHandoverClient({
  rows,
  recentHandovers,
}: {
  rows: CrCashSummaryItem[];
  recentHandovers: Array<{
    id: string;
    crName: string;
    amount: number;
    notes: string | null;
    handedOverAt: string;
  }>;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [modalCr, setModalCr] = useState<CrCashSummaryItem | null>(null);
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [approvingCrId, setApprovingCrId] = useState<string | null>(null);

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
        `Approved ${approved} photo-complete students for ${row.fullName}.`,
        "success"
      );
      router.refresh();
    } finally {
      setApprovingCrId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">
          CR / GR Cash Handover Ledger
        </h1>
        <p className="text-sm text-slate-600">
          Track collected cash vs handed over amounts per CR/GR and batch-approve
          photo-complete cash students.
        </p>
      </div>

      {/* Per-CR Reconciliation Cards / Table */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {rows.map((r) => (
          <Card key={r.userId} className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-bold text-slate-900">{r.fullName}</p>
                <p className="text-xs text-slate-500">
                  {r.role.toUpperCase()} · {r.classLabel} · {r.totalStudents}{" "}
                  students
                </p>
              </div>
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

            <div className="flex flex-col sm:flex-row gap-2.5">
              <Button
                type="button"
                variant="primary"
                size="md"
                className="flex-1"
                disabled={r.outstanding <= 0}
                onClick={() => {
                  if (r.outstanding <= 0) return;
                  setModalCr(r);
                  setAmount(String(r.outstanding));
                  setNotes("");
                }}
              >
                <Plus className="h-4 w-4" />
                {r.outstanding <= 0 ? "All Cash Settled" : "Record Cash Received"}
              </Button>

              {r.photoReadyPendingIds.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  className="flex-1"
                  loading={approvingCrId === r.userId}
                  onClick={() => handleBatchApproveCr(r)}
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Approve Ready ({r.photoReadyPendingIds.length})
                </Button>
              )}
            </div>
          </Card>
        ))}

        {rows.length === 0 && (
          <Card className="p-6 text-sm text-slate-500 md:col-span-2">
            No CR/GR accounts found yet.
          </Card>
        )}
      </div>

      {/* Recent Handover History */}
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
    </div>
  );
}
