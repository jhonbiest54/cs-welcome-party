"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckSquare,
  Download,
  Search,
  Square,
} from "lucide-react";
import { Button, Card, LoadMoreControls, useToast } from "@/components/ui";
import type { PayMethod, ProgramType, RegStatus } from "@/types/database";

export interface RegistrationListItem {
  id: string;
  reg_id: string;
  full_name: string;
  phone: string;
  program: ProgramType;
  semester: number;
  section: "A" | "B" | "C";
  pay_method: PayMethod;
  trx_id: string | null;
  amount: number;
  photo_path: string | null;
  duplicate_warning: boolean;
  status: RegStatus;
  collected_by_staff_id: string | null;
  collector_name: string | null;
  collector_role?: "cr" | "gr" | null;
  own_staff_role?: "cr" | "gr" | null;
  payment_verified: boolean;
  created_at: string;
}

export interface CrGrDirectoryItem {
  user_id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: "cr" | "gr";
  assigned_program: ProgramType | null;
  assigned_semester: number | null;
  assigned_section: "A" | "B" | "C" | null;
  onboarding_status: string;
  active: boolean;
  own_registration_id: string | null;
  own_reg_id_code: string | null;
  own_reg_status: RegStatus | null;
  collected_count: number;
}

const STATUS_BADGE: Record<RegStatus, string> = {
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  approved: "border-emerald-200 bg-emerald-50 text-emerald-800",
  resubmit: "border-orange-300 bg-orange-50 text-orange-800",
  rejected: "border-rose-200 bg-rose-50 text-rose-800",
};

export function RegistrationsManager({
  items,
  initialStatus = "all",
  crCollectors,
  crDirectory = [],
}: {
  items: RegistrationListItem[];
  initialStatus?: string;
  crCollectors: Array<{ user_id: string; full_name: string; role?: "cr" | "gr" }>;
  crDirectory?: CrGrDirectoryItem[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [statusFilter, setStatusFilter] = useState<string>(initialStatus);
  const [methodFilter, setMethodFilter] = useState<string>("all");
  const [crFilter, setCrFilter] = useState<string>("all");
  const [dupOnly, setDupOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(8);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchProgress, setBatchProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (methodFilter !== "all" && item.pay_method !== methodFilter)
        return false;
      if (crFilter !== "all" && item.collected_by_staff_id !== crFilter)
        return false;
      if (dupOnly && !item.duplicate_warning) return false;
      if (q) {
        const ownRoleText =
          item.own_staff_role === "gr"
            ? "gr girls representative"
            : item.own_staff_role === "cr"
              ? "cr class representative"
              : "";
        const collectorRoleText =
          item.collector_role === "gr"
            ? "gr girls representative"
            : item.collector_role === "cr"
              ? "cr class representative"
              : "";
        const hay =
          `${item.reg_id} ${item.full_name} ${item.phone} ${item.trx_id ?? ""} ${item.program} sem ${item.semester} semester ${item.semester} sec ${item.section} section ${item.section} ${item.collector_name ?? ""} ${collectorRoleText} ${ownRoleText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, statusFilter, methodFilter, crFilter, dupOnly, query]);

  const matchedCrGr = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q && crFilter === "all") return [];
    return crDirectory.filter((c) => {
      if (crFilter !== "all" && c.user_id !== crFilter) return false;
      if (!q) return true;
      const roleWords =
        c.role === "gr"
          ? "gr girls representative"
          : "cr class representative";
      const cls = c.assigned_program
        ? `${c.assigned_program} sem ${c.assigned_semester ?? ""} semester ${c.assigned_semester ?? ""} sec ${c.assigned_section ?? ""} section ${c.assigned_section ?? ""}`
        : "";
      const hay =
        `${c.full_name} ${c.email} ${c.phone ?? ""} ${roleWords} ${cls} ${c.own_reg_id_code ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [crDirectory, query, crFilter]);

  const approvableIds = useMemo(
    () =>
      filtered
        .filter((r) => r.status !== "approved" && r.payment_verified)
        .map((r) => r.id),
    [filtered]
  );

  const PAGE_STEP = 8;
  const paginated = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount]
  );

  useEffect(() => {
    setVisibleCount(PAGE_STEP);
  }, [statusFilter, methodFilter, crFilter, dupOnly, query]);

  function toggleOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function toggleSelectAllApprovable() {
    if (selectedIds.length === approvableIds.length && approvableIds.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(approvableIds);
    }
  }

  async function handleBatchApprove() {
    if (selectedIds.length === 0) return;
    const CHUNK = 8;
    const total = selectedIds.length;
    setBatchProgress({ done: 0, total });

    let succeeded = 0;
    let skipped = 0;
    let failed = 0;

    for (let i = 0; i < total; i += CHUNK) {
      const slice = selectedIds.slice(i, i + CHUNK);
      const res = await fetch("/api/admin/approve-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: slice }),
      });
      const json = (await res.json().catch(() => null)) as {
        succeeded?: string[];
        skippedMissingPhoto?: string[];
        failed?: Array<{ id: string }>;
      } | null;

      succeeded += json?.succeeded?.length ?? 0;
      skipped += json?.skippedMissingPhoto?.length ?? 0;
      failed += json?.failed?.length ?? 0;
      setBatchProgress({ done: Math.min(total, i + slice.length), total });
    }

    setBatchProgress(null);
    setSelectedIds([]);
    pushToast(
      `Batch complete: ${succeeded} approved, ${skipped} skipped (no photo), ${failed} failed.`,
      failed > 0 ? "info" : "success"
    );
    router.refresh();
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
              Registrations Queue
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Showing {filtered.length} of {items.length} entries
            </p>
          </div>

          <a
            href="/api/admin/passes/zip"
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-300 px-3 text-xs font-semibold text-slate-700 hover:text-orange-700 shrink-0 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-slate-600 shrink-0" />
            <span>Passes ZIP</span>
          </a>
        </div>

        {selectedIds.length > 0 && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={batchProgress !== null}
            onClick={handleBatchApprove}
            className="w-full sm:w-auto"
          >
            {batchProgress
              ? `Approving ${batchProgress.done}/${batchProgress.total}...`
              : `Batch Approve (${selectedIds.length})`}
          </Button>
        )}
      </div>

      {/* Progress Bar */}
      {batchProgress && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50 p-4 space-y-2">
          <div className="flex justify-between text-xs font-bold text-orange-900">
            <span>Generating &amp; signing pass cards (8 per batch)...</span>
            <span>
              {batchProgress.done} / {batchProgress.total}
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-orange-200 overflow-hidden">
            <div
              className="h-full bg-orange-600 transition-all"
              style={{
                width: `${Math.round(
                  (batchProgress.done / Math.max(1, batchProgress.total)) * 100
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Compact Filters */}
      <Card className="p-3 sm:p-4 space-y-2">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
          <div className="lg:col-span-5 relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search student or CR/GR name, role, Reg ID, phone, class..."
              className="w-full min-h-[38px] rounded-xl border border-[#dfd7cb] bg-white pl-9 pr-3 text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-orange-500"
            />
          </div>

          <div className="lg:col-span-7 grid grid-cols-3 gap-1.5">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="min-h-[38px] rounded-xl border border-[#dfd7cb] bg-white px-2 text-[11px] sm:text-xs font-medium text-slate-900 truncate"
            >
              <option value="all">All Status</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="resubmit">Resubmit</option>
              <option value="rejected">Rejected</option>
            </select>

            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              aria-label="Filter by payment method"
              className="min-h-[38px] rounded-xl border border-[#dfd7cb] bg-white px-2 text-[11px] sm:text-xs font-medium text-slate-900 truncate"
            >
              <option value="all">All Pay</option>
              <option value="jazzcash">JazzCash</option>
              <option value="easypaisa">Easypaisa</option>
              <option value="bank">Bank</option>
              <option value="cash">CR / GR Cash</option>
            </select>

            <select
              value={crFilter}
              onChange={(e) => setCrFilter(e.target.value)}
              aria-label="Filter by CR or GR"
              className="min-h-[38px] rounded-xl border border-[#dfd7cb] bg-white px-2 text-[11px] sm:text-xs font-medium text-slate-900 truncate"
            >
              <option value="all">All CR / GRs</option>
              {crCollectors.map((c) => (
                <option key={c.user_id} value={c.user_id}>
                  {c.full_name} ({(c.role ?? "cr").toUpperCase()})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={dupOnly}
              onChange={(e) => setDupOnly(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-orange-600"
            />
            Duplicates Only
          </label>

          {approvableIds.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAllApprovable}
              className="min-h-[30px] inline-flex items-center gap-1 text-[11px] font-bold text-orange-700 hover:text-orange-600 cursor-pointer"
            >
              {selectedIds.length === approvableIds.length ? (
                <CheckSquare className="h-3.5 w-3.5" />
              ) : (
                <Square className="h-3.5 w-3.5" />
              )}
              Select Ready ({approvableIds.length})
            </button>
          )}
        </div>
      </Card>

      {/* Matched CR & GR Directory Cards (covers registered & not-yet-registered CR/GRs) */}
      {matchedCrGr.length > 0 && (
        <Card className="p-3.5 sm:p-4 space-y-2.5 border-orange-200 bg-orange-50/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-orange-800">
              Matching CR &amp; GR Accounts ({matchedCrGr.length})
            </p>
            <span className="text-[11px] text-slate-600">
              Includes CR/GRs even before their own registration entry is submitted
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {matchedCrGr.map((c) => {
              const cls = c.assigned_program
                ? `${c.assigned_program.toUpperCase()} · Sem ${c.assigned_semester ?? "?"} (${c.assigned_section ?? "?"})`
                : "No class assigned";
              return (
                <div
                  key={c.user_id}
                  className="rounded-2xl border border-[#e7dfd4] bg-white p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900 truncate">
                        {c.full_name}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                          c.role === "gr"
                            ? "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700"
                            : "border-orange-200 bg-orange-50 text-orange-700"
                        }`}
                      >
                        {c.role.toUpperCase()}
                      </span>
                      {c.own_reg_id_code ? (
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                            c.own_reg_status
                              ? STATUS_BADGE[c.own_reg_status]
                              : "border-slate-200 bg-slate-100 text-slate-700"
                          }`}
                        >
                          {c.own_reg_id_code} · {(c.own_reg_status ?? "registered").toUpperCase()}
                        </span>
                      ) : (
                        <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono-code text-[10px] font-semibold text-slate-600">
                          Not Registered Yet
                        </span>
                      )}
                    </div>
                    <p className="text-slate-600 break-words">
                      {cls} · {c.phone ?? c.email} · {c.collected_count} collected
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {c.own_registration_id && (
                      <Link
                        href={`/admin/registrations/${c.own_registration_id}`}
                        className="min-h-[32px] inline-flex items-center rounded-lg bg-slate-900 hover:bg-slate-800 px-2.5 text-[11px] font-bold text-white"
                      >
                        Inspect Own
                      </Link>
                    )}
                    <Link
                      href={`/admin/cash/${c.user_id}`}
                      className="min-h-[32px] inline-flex items-center rounded-lg border border-[#dfd7cb] bg-white hover:border-orange-300 px-2.5 text-[11px] font-semibold text-slate-700 hover:text-orange-700"
                    >
                      Cash Desk
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Mobile Stacked Cards */}
      <div className="md:hidden space-y-3">
        {paginated.map((r) => {
          const canSelect = r.status !== "approved" && r.payment_verified;
          const isChecked = selectedIds.includes(r.id);
          return (
            <Card
              key={r.id}
              className="relative isolate overflow-hidden [contain:layout_paint] [transform:translateZ(0)] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  {canSelect && (
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleOne(r.id)}
                      aria-label={`Select ${r.full_name}`}
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-orange-600"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="font-mono-code text-xs font-semibold text-slate-500">
                      {r.reg_id}
                    </p>
                    <p className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                      <span className="truncate">{r.full_name}</span>
                      {r.own_staff_role && (
                        <span
                          className={`rounded-full border px-1.5 py-0.5 font-mono-code text-[10px] font-bold uppercase shrink-0 ${
                            r.own_staff_role === "gr"
                              ? "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700"
                              : "border-orange-200 bg-orange-50 text-orange-700"
                          }`}
                        >
                          {r.own_staff_role.toUpperCase()}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-600">
                      {r.program.toUpperCase()} · Sem {r.semester} ({r.section}) ·{" "}
                      {r.phone}
                    </p>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${STATUS_BADGE[r.status]}`}
                >
                  {r.status}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-lg bg-slate-100 px-2 py-1 font-semibold uppercase text-slate-700">
                  {r.pay_method} · {r.amount} PKR
                </span>
                {r.collector_name && (
                  <span
                    className={`rounded-lg border px-2 py-1 font-semibold ${
                      r.collector_role === "gr"
                        ? "bg-fuchsia-50 border-fuchsia-200 text-fuchsia-800"
                        : "bg-orange-50 border-orange-200 text-orange-800"
                    }`}
                  >
                    {(r.collector_role ?? "cr").toUpperCase()}: {r.collector_name}
                  </span>
                )}
                {!r.payment_verified && r.status !== "approved" && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 border border-rose-200 px-2 py-1 font-bold text-rose-800">
                    Payment Not Verified
                  </span>
                )}
                {r.duplicate_warning && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2 py-1 font-semibold text-rose-800">
                    <AlertTriangle className="h-3 w-3" /> Duplicate
                  </span>
                )}
              </div>

              <Link
                href={`/admin/registrations/${r.id}`}
                className="min-h-[44px] w-full inline-flex items-center justify-center rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-bold text-white"
              >
                Inspect &amp; Verify
              </Link>
            </Card>
          );
        })}
      </div>

      {/* Desktop Data Table */}
      <Card className="hidden md:block overflow-hidden">
        <div className="overflow-x-auto no-scrollbar">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#faf8f5] border-b border-[#ede4d8] text-xs font-bold text-slate-600 uppercase">
              <tr>
                <th className="py-3 px-4 w-10">Sel</th>
                <th className="py-3 px-4">Student &amp; Reg ID</th>
                <th className="py-3 px-4">Class</th>
                <th className="py-3 px-4">Payment</th>
                <th className="py-3 px-4">Flags</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ede4d8]">
              {paginated.map((r) => {
                const canSelect = r.status !== "approved" && r.payment_verified;
                const isChecked = selectedIds.includes(r.id);
                return (
                  <tr key={r.id} className="hover:bg-[#faf8f5]/70">
                    <td className="py-3 px-4">
                      {canSelect ? (
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleOne(r.id)}
                          aria-label={`Select ${r.full_name}`}
                          className="h-4 w-4 rounded border-slate-300 text-orange-600"
                        />
                      ) : null}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                        <span>{r.full_name}</span>
                        {r.own_staff_role && (
                          <span
                            className={`rounded-full border px-1.5 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                              r.own_staff_role === "gr"
                                ? "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700"
                                : "border-orange-200 bg-orange-50 text-orange-700"
                            }`}
                          >
                            {r.own_staff_role.toUpperCase()}
                          </span>
                        )}
                      </p>
                      <p className="font-mono-code text-xs text-slate-500">
                        {r.reg_id} · {r.phone}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold text-slate-700">
                      {r.program.toUpperCase()} · Sem {r.semester} ({r.section})
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <p className="font-bold uppercase text-slate-800">
                        {r.pay_method} · {r.amount} PKR
                      </p>
                      <p className="font-mono-code text-slate-500">
                        {r.collector_name
                          ? `${(r.collector_role ?? "cr").toUpperCase()}: ${r.collector_name}`
                          : r.trx_id ?? "—"}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1.5">
                        {!r.payment_verified && r.status !== "approved" && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 border border-rose-200 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                            Payment Not Verified
                          </span>
                        )}
                        {r.duplicate_warning && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                            <AlertTriangle className="h-3 w-3" /> Duplicate
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${STATUS_BADGE[r.status]}`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Link
                        href={`/admin/registrations/${r.id}`}
                        className="inline-flex items-center rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Review
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {filtered.length === 0 && (
        <Card className="p-6 text-center text-xs text-slate-500">
          {matchedCrGr.length > 0
            ? `No student registration rows matched directly — ${matchedCrGr.length} matching CR/GR account${matchedCrGr.length === 1 ? "" : "s"} shown above.`
            : "No registrations matched your current search or filters."}
        </Card>
      )}

      <LoadMoreControls
        totalItems={filtered.length}
        visibleCount={visibleCount}
        step={PAGE_STEP}
        onLoadMore={() => setVisibleCount((v) => v + PAGE_STEP)}
        onShowAll={() => setVisibleCount(filtered.length)}
      />
    </div>
  );
}
