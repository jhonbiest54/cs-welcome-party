"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Filter,
  Search,
  Users,
} from "lucide-react";
import { Button, Card, useToast } from "@/components/ui";
import type { CrCashSummaryItem } from "@/components/admin/CashHandoverClient";

const CANONICAL_SEMESTER_SECTIONS: Array<{
  semester: number;
  title: string;
  sections: string[];
}> = [
  {
    semester: 1,
    title: "Semester 1",
    sections: [
      "BSCS Sem 1 (A)",
      "BSCS Sem 1 (B)",
      "BSCS Sem 1 (C)",
      "BSAI Sem 1 (A)",
      "BSAI Sem 1 (B)",
      "BSSE Sem 1 (A)",
      "BSSE Sem 1 (B)",
      "BSCYS Sem 1 (A)",
      "BSCYS Sem 1 (B)",
    ],
  },
  {
    semester: 3,
    title: "Semester 3",
    sections: [
      "BSCS Sem 3 (A)",
      "BSCS Sem 3 (B)",
      "BSCS Sem 3 (C)",
      "BSAI Sem 3 (A)",
      "BSAI Sem 3 (B)",
      "BSAI Sem 3 (C)",
      "BSSE Sem 3 (A)",
      "BSSE Sem 3 (B)",
      "BSSE Sem 3 (C)",
      "BSCYS Sem 3 (A)",
      "BSCYS Sem 3 (B)",
      "BSCYS Sem 3 (C)",
    ],
  },
  {
    semester: 5,
    title: "Semester 5",
    sections: [
      "BSCS Sem 5 (A)",
      "BSCS Sem 5 (B)",
      "BSAI Sem 5 (A)",
      "BSAI Sem 5 (B)",
      "BSSE Sem 5 (A)",
      "BSSE Sem 5 (B)",
      "BSCYS Sem 5 (A)",
      "BSCYS Sem 5 (B)",
    ],
  },
  {
    semester: 7,
    title: "Semester 7",
    sections: [
      "BSCS Sem 7 (A)",
      "BSCS Sem 7 (B)",
      "BSAI Sem 7 (A)",
      "BSAI Sem 7 (B)",
      "BSSE Sem 7 (A)",
      "BSSE Sem 7 (B)",
      "BSCYS Sem 7",
    ],
  },
];

function formatSemesterTableText(
  items: Array<{ section: string; count: number }>,
  total: number
): string {
  const padWidth = 15;
  const lines = [
    `${"Section".padEnd(padWidth)} - Registrations`,
    `${"-".repeat(padWidth)} - -------------`,
    ...items.map((it) => `${it.section.padEnd(padWidth)} - ${it.count}`),
    `${"TOTAL".padEnd(padWidth)} - ${total}`,
  ];
  return lines.join("\n");
}

function formatReportText(row: CrCashSummaryItem): string {
  const roleLabel = row.role.toUpperCase();
  const ownFeeLabel =
    row.ownFeeStatus === "verified"
      ? "Paid / Verified"
      : row.ownFeeStatus === "pending_verification"
        ? "Pending Verification"
        : "Due";

  const lines = [
    `*${roleLabel} REPORT — ${row.fullName}*`,
    `Class: ${row.classLabel}`,
    `Own Fee: ${ownFeeLabel}`,
    `-----------------------------`,
    `Total Active Students: ${row.totalStudents}`,
    `Approved: ${row.approvedCount ?? 0} | Pending: ${row.pendingCount ?? 0} | Resubmit: ${row.resubmitCount ?? 0} | Rejected: ${row.rejectedCount ?? 0}`,
    `Total Collected: ${row.collected.toLocaleString()} PKR`,
    `Settled with Admin: ${row.handedOver.toLocaleString()} PKR (Cash: ${(row.settledCash ?? 0).toLocaleString()} PKR | Online: ${(row.settledOnline ?? 0).toLocaleString()} PKR)`,
    `Remaining Balance Due: ${row.outstanding.toLocaleString()} PKR`,
  ];

  const students = row.students ?? [];
  if (students.length > 0) {
    lines.push(`-----------------------------`, `Students (${students.length}):`);
    students.forEach((s, idx) => {
      lines.push(
        `${idx + 1}. ${s.fullName} (${s.regId}) — ${s.amount.toLocaleString()} PKR [${s.status.toUpperCase()}]`
      );
    });
  }

  return lines.join("\n");
}

export function CrGrReportsPanel({ rows }: { rows: CrCashSummaryItem[] }) {
  const { pushToast } = useToast();
  const [roleFilter, setRoleFilter] = useState<"all" | "cr" | "gr">("all");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "balance_due" | "settled" | "own_due"
  >("all");
  const [search, setSearch] = useState("");
  const [expandedStudents, setExpandedStudents] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const classOptions = useMemo(() => {
    const unique = Array.from(new Set(rows.map((r) => r.classLabel).filter(Boolean)));
    return unique.sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const semesterTables = useMemo(() => {
    const countsBySection = new Map<string, { count: number; amount: number }>();
    for (const r of rows) {
      if (roleFilter !== "all" && r.role !== roleFilter) continue;
      const key = r.classLabel.trim();
      const prev = countsBySection.get(key) ?? { count: 0, amount: 0 };
      countsBySection.set(key, {
        count: prev.count + r.totalStudents,
        amount: prev.amount + r.collected,
      });
    }

    const usedKeys = new Set<string>();
    const groups = CANONICAL_SEMESTER_SECTIONS.map((sem) => {
      const items = sem.sections.map((sec) => {
        const hit = countsBySection.get(sec);
        if (hit) usedKeys.add(sec);
        // Handle BSCYS Sem 7 matching "BSCYS Sem 7 (A)" or "BSCYS Sem 7 ()"
        let count = hit?.count ?? 0;
        let amount = hit?.amount ?? 0;
        if (sec === "BSCYS Sem 7" && !hit) {
          for (const [k, v] of countsBySection.entries()) {
            if (k.startsWith("BSCYS Sem 7")) {
              usedKeys.add(k);
              count += v.count;
              amount += v.amount;
            }
          }
        }
        return { section: sec, count, amount };
      });
      const total = items.reduce((s, it) => s + it.count, 0);
      const totalAmount = items.reduce((s, it) => s + it.amount, 0);
      return {
        semester: sem.semester,
        title: sem.title,
        items,
        total,
        totalAmount,
        text: formatSemesterTableText(items, total),
      };
    });

    const extraItems: Array<{ section: string; count: number; amount: number }> = [];
    for (const [k, v] of countsBySection.entries()) {
      if (!usedKeys.has(k)) {
        extraItems.push({ section: k, count: v.count, amount: v.amount });
      }
    }
    if (extraItems.length > 0) {
      const extraTotal = extraItems.reduce((s, it) => s + it.count, 0);
      const extraAmount = extraItems.reduce((s, it) => s + it.amount, 0);
      groups.push({
        semester: 99,
        title: "Other Sections",
        items: extraItems,
        total: extraTotal,
        totalAmount: extraAmount,
        text: formatSemesterTableText(extraItems, extraTotal),
      });
    }

    return groups;
  }, [rows, roleFilter]);

  async function copySemesterTable(key: string, text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      pushToast(`Copied ${label} table.`, "success");
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      pushToast("Could not copy table to clipboard.", "error");
    }
  }

  const grandTableTotal = useMemo(
    () => semesterTables.reduce((s, g) => s + g.total, 0),
    [semesterTables]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (roleFilter !== "all" && r.role !== roleFilter) return false;
      if (classFilter !== "all" && r.classLabel !== classFilter) return false;
      if (statusFilter === "balance_due" && r.outstanding <= 0) return false;
      if (statusFilter === "settled" && r.outstanding > 0) return false;
      if (statusFilter === "own_due" && r.ownFeeStatus !== "due") return false;
      if (q) {
        const hitHeader =
          r.fullName.toLowerCase().includes(q) ||
          r.classLabel.toLowerCase().includes(q) ||
          r.role.toLowerCase().includes(q);
        const hitStudent = (r.students ?? []).some(
          (s) =>
            s.fullName.toLowerCase().includes(q) ||
            s.regId.toLowerCase().includes(q)
        );
        if (!hitHeader && !hitStudent) return false;
      }
      return true;
    });
  }, [rows, roleFilter, classFilter, statusFilter, search]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, r) => {
        acc.students += r.totalStudents;
        acc.approved += r.approvedCount ?? 0;
        acc.pending += r.pendingCount ?? 0;
        acc.resubmit += r.resubmitCount ?? 0;
        acc.rejected += r.rejectedCount ?? 0;
        acc.collected += r.collected;
        acc.settled += r.handedOver;
        acc.settledCash += r.settledCash ?? 0;
        acc.settledOnline += r.settledOnline ?? 0;
        acc.outstanding += r.outstanding;
        return acc;
      },
      {
        students: 0,
        approved: 0,
        pending: 0,
        resubmit: 0,
        rejected: 0,
        collected: 0,
        settled: 0,
        settledCash: 0,
        settledOnline: 0,
        outstanding: 0,
      }
    );
  }, [filtered]);

  async function copySingleReport(row: CrCashSummaryItem) {
    try {
      await navigator.clipboard.writeText(formatReportText(row));
      setCopiedId(row.userId);
      pushToast(`Copied ${row.role.toUpperCase()} report for ${row.fullName}.`, "success");
      setTimeout(() => setCopiedId((prev) => (prev === row.userId ? null : prev)), 2000);
    } catch {
      pushToast("Could not copy report to clipboard.", "error");
    }
  }

  async function copyAllFiltered() {
    if (filtered.length === 0) return;
    const text = filtered.map((r) => formatReportText(r)).join("\n\n==============================\n\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId("__all__");
      pushToast(`Copied ${filtered.length} CR/GR reports.`, "success");
      setTimeout(() => setCopiedId((prev) => (prev === "__all__" ? null : prev)), 2000);
    } catch {
      pushToast("Could not copy reports to clipboard.", "error");
    }
  }

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-orange-600" />
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
              Section-Wise CR &amp; GR Reports
            </h2>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={filtered.length === 0}
            onClick={() => void copyAllFiltered()}
          >
            {copiedId === "__all__" ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <ClipboardCopy className="h-3.5 w-3.5 text-orange-600" />
            )}
            Copy Filtered ({filtered.length})
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {/* Role Filter Pills */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#e7dfd4] bg-[#faf7f2] p-1">
            {(
              [
                { id: "all", label: `All (${rows.length})` },
                { id: "cr", label: `CR (${rows.filter((r) => r.role === "cr").length})` },
                { id: "gr", label: `GR (${rows.filter((r) => r.role === "gr").length})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRoleFilter(opt.id)}
                className={`min-h-[34px] rounded-lg px-2 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  roleFilter === opt.id
                    ? "bg-orange-600 text-white shadow-xs"
                    : "text-slate-600 hover:bg-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Section / Class Filter */}
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Filter by section"
            className="min-h-[42px] rounded-xl border border-[#e7dfd4] bg-white px-3 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
          >
            <option value="all">All Sections ({classOptions.length})</option>
            {classOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {/* Payment Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(
                e.target.value as "all" | "balance_due" | "settled" | "own_due"
              )
            }
            aria-label="Filter by payment status"
            className="min-h-[42px] rounded-xl border border-[#e7dfd4] bg-white px-3 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
          >
            <option value="all">All Payment States</option>
            <option value="balance_due">Has Balance Due</option>
            <option value="settled">Fully Settled</option>
            <option value="own_due">Own Fee Due</option>
          </select>

          {/* Search */}
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search CR/GR, section, or student..."
              className="w-full min-h-[42px] rounded-xl border border-[#e7dfd4] bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-500/30"
            />
          </div>
        </div>

        {/* Filtered Totals Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
          <div className="rounded-xl border border-[#ede4d8] bg-[#faf7f2] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase text-slate-500">Students</p>
            <p className="text-sm font-extrabold text-slate-900 tabular-nums">
              {totals.students}{" "}
              <span className="text-[11px] font-semibold text-emerald-700">
                ({totals.approved} ok)
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-[#ede4d8] bg-[#faf7f2] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase text-slate-500">Pending / Issue</p>
            <p className="text-sm font-extrabold text-amber-700 tabular-nums">
              {totals.pending} pend · {totals.resubmit + totals.rejected} flag
            </p>
          </div>
          <div className="rounded-xl border border-[#ede4d8] bg-[#faf7f2] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase text-slate-500">Collected</p>
            <p className="text-sm font-extrabold text-slate-900 tabular-nums">
              {totals.collected.toLocaleString()} PKR
            </p>
          </div>
          <div className="rounded-xl border border-[#ede4d8] bg-[#faf7f2] px-3 py-2">
            <p className="text-[10px] font-semibold uppercase text-slate-500">Settled</p>
            <p className="text-sm font-extrabold text-emerald-700 tabular-nums">
              {totals.settled.toLocaleString()} PKR
            </p>
          </div>
          <div className="rounded-xl border border-[#ede4d8] bg-[#faf7f2] px-3 py-2 col-span-2 sm:col-span-1">
            <p className="text-[10px] font-semibold uppercase text-slate-500">Balance Due</p>
            <p className="text-sm font-extrabold text-orange-700 tabular-nums">
              {totals.outstanding.toLocaleString()} PKR
            </p>
          </div>
        </div>
      </Card>

      {/* Semester-Wise Section Registration Tables (Copy-Ready List) */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Section-Wise Registrations List ({grandTableTotal} Total)
            </h3>
            <p className="text-[11px] text-slate-500">
              Exact semester-wise breakdown ready to copy for WhatsApp updates.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              void copySemesterTable(
                "__all_tables__",
                semesterTables.map((g) => g.text).join("\n\n"),
                "All Semesters"
              )
            }
          >
            {copiedId === "__all_tables__" ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <ClipboardCopy className="h-3.5 w-3.5 text-orange-600" />
            )}
            Copy All Tables
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {semesterTables.map((group) => (
            <div
              key={group.semester}
              className="rounded-xl border border-[#e7dfd4] bg-[#faf7f2] p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold text-slate-900">
                    {group.title}
                  </span>
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-extrabold text-orange-800 tabular-nums">
                    TOTAL: {group.total} · {group.totalAmount.toLocaleString()} PKR
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void copySemesterTable(
                      `sem-${group.semester}`,
                      group.text,
                      group.title
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white hover:border-orange-400 px-2 py-1 text-[10px] font-bold text-slate-700 cursor-pointer"
                >
                  {copiedId === `sem-${group.semester}` ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <ClipboardCopy className="h-3 w-3 text-orange-600" />
                  )}
                  {copiedId === `sem-${group.semester}` ? "Copied" : "Copy"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg border border-[#ede4d8] bg-white p-2.5 font-mono-code text-[11px] leading-relaxed text-slate-800">
                {group.text}
              </pre>
            </div>
          ))}
        </div>
      </Card>

      {/* One-by-One CR & GR Cards */}
      {filtered.length === 0 ? (
        <Card className="p-6 text-center text-xs text-slate-500">
          No CR or GR accounts match the selected filters.
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {filtered.map((r) => {
            const isExpanded = !!expandedStudents[r.userId];
            const students = r.students ?? [];
            const isGr = r.role === "gr";

            return (
              <Card key={r.userId} className="p-4 space-y-3">
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-sm font-extrabold text-slate-900 truncate">
                        {r.fullName}
                      </h3>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold uppercase shrink-0 ${
                          isGr
                            ? "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700"
                            : "border-orange-200 bg-orange-50 text-orange-700"
                        }`}
                      >
                        {r.role.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{r.classLabel}</p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copySingleReport(r)}
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-400 px-2.5 text-[11px] font-bold text-slate-800 transition-colors cursor-pointer"
                    >
                      {copiedId === r.userId ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <ClipboardCopy className="h-3.5 w-3.5 text-orange-600" />
                      )}
                      {copiedId === r.userId ? "Copied" : "Copy"}
                    </button>
                    <Link
                      href={`/admin/cash/${r.userId}`}
                      className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-[#dfd7cb] bg-[#faf7f2] hover:border-orange-400 px-2.5 text-[11px] font-bold text-slate-700"
                    >
                      Open
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>

                {/* Badges Row */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  <span
                    className={`rounded-full border px-2 py-0.5 ${
                      r.ownFeeStatus === "verified"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : r.ownFeeStatus === "pending_verification"
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-rose-200 bg-rose-50 text-rose-700"
                    }`}
                  >
                    OWN FEE:{" "}
                    {r.ownFeeStatus === "verified"
                      ? "PAID"
                      : r.ownFeeStatus === "pending_verification"
                        ? "PENDING"
                        : "DUE"}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 ${
                      r.outstanding > 0
                        ? "border-orange-200 bg-orange-50 text-orange-700"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {r.outstanding > 0
                      ? `BALANCE DUE: ${r.outstanding.toLocaleString()} PKR`
                      : "SETTLED"}
                  </span>
                </div>

                {/* Counts + Money Grid */}
                <div className="grid grid-cols-4 gap-2 rounded-xl border border-[#ede4d8] bg-[#faf7f2] p-2.5 text-center">
                  <div>
                    <p className="text-[10px] font-semibold text-slate-500">Approved</p>
                    <p className="text-xs font-extrabold text-emerald-700 tabular-nums">
                      {r.approvedCount ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-slate-500">Pending</p>
                    <p className="text-xs font-extrabold text-amber-700 tabular-nums">
                      {r.pendingCount ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-slate-500">Resubmit</p>
                    <p className="text-xs font-extrabold text-orange-700 tabular-nums">
                      {r.resubmitCount ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold text-slate-500">Rejected</p>
                    <p className="text-xs font-extrabold text-rose-700 tabular-nums">
                      {r.rejectedCount ?? 0}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-xl border border-[#ede4d8] bg-white px-2.5 py-2">
                    <p className="text-[10px] text-slate-500">Collected</p>
                    <p className="font-extrabold text-slate-900 tabular-nums">
                      {r.collected.toLocaleString()} PKR
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#ede4d8] bg-white px-2.5 py-2">
                    <p className="text-[10px] text-slate-500">Settled</p>
                    <p className="font-extrabold text-emerald-700 tabular-nums">
                      {r.handedOver.toLocaleString()} PKR
                    </p>
                    <p className="text-[9px] text-slate-500 tabular-nums">
                      C: {(r.settledCash ?? 0).toLocaleString()} · O:{" "}
                      {(r.settledOnline ?? 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#ede4d8] bg-white px-2.5 py-2">
                    <p className="text-[10px] text-slate-500">Balance Due</p>
                    <p className="font-extrabold text-orange-700 tabular-nums">
                      {r.outstanding.toLocaleString()} PKR
                    </p>
                  </div>
                </div>

                {/* Expandable Student List */}
                <div className="border-t border-[#efe7dc] pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedStudents((prev) => ({
                        ...prev,
                        [r.userId]: !prev[r.userId],
                      }))
                    }
                    className="w-full flex items-center justify-between text-xs font-bold text-slate-700 hover:text-orange-700 cursor-pointer py-1"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 text-orange-600" />
                      Student List ({students.length})
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>

                  {isExpanded && (
                    <div className="mt-2 max-h-56 overflow-y-auto space-y-1.5 pr-1">
                      {students.length === 0 ? (
                        <p className="text-[11px] text-slate-500 py-1">
                          No students registered under this {r.role.toUpperCase()} yet.
                        </p>
                      ) : (
                        students.map((s) => (
                          <div
                            key={s.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-[#ede4d8] bg-[#faf7f2] px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-slate-900 truncate">
                                {s.fullName}
                              </p>
                              <p className="text-[10px] text-slate-500 font-mono-code">
                                {s.regId} · {s.amount.toLocaleString()} PKR
                              </p>
                            </div>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase shrink-0 ${
                                s.status === "approved"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : s.status === "pending"
                                    ? "bg-amber-100 text-amber-800"
                                    : s.status === "resubmit"
                                      ? "bg-orange-100 text-orange-800"
                                      : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {s.status}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
