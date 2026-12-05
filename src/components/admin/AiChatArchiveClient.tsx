"use client";

import { useMemo, useState } from "react";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Users,
} from "lucide-react";
import { Card, Input, Select } from "@/components/ui";
import type {
  CrGrChatArchiveRow,
  CrGrChatSummaryStats,
} from "@/lib/admin/ai-chat-archive";

function formatPktDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-PK", {
      timeZone: "Asia/Karachi",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

const PAGE_SIZE = 5;

export function AiChatArchiveClient({
  initialRows,
  initialStats,
  initialNudgesEnabled = true,
}: {
  initialRows: CrGrChatArchiveRow[];
  initialStats: CrGrChatSummaryStats;
  initialNudgesEnabled?: boolean;
}) {
  const [rows, setRows] = useState<CrGrChatArchiveRow[]>(initialRows);
  const [stats, setStats] = useState<CrGrChatSummaryStats>(initialStats);
  const [nudgesEnabled, setNudgesEnabled] = useState(initialNudgesEnabled);
  const [togglingNudges, setTogglingNudges] = useState(false);
  const [nudgeError, setNudgeError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "cr" | "gr">("all");
  const [userFilter, setUserFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "normal" | "blocked">(
    "all"
  );
  const [currentPage, setCurrentPage] = useState(1);

  const userOptions = useMemo(() => {
    const map = new Map<string, { userId: string; label: string }>();
    for (const r of rows) {
      if (!map.has(r.userId)) {
        map.set(r.userId, {
          userId: r.userId,
          label: `${r.fullName} (${r.role.toUpperCase()} · ${r.classLabel})`,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.label.localeCompare(b.label)
    );
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (roleFilter !== "all" && r.role !== roleFilter) return false;
      if (userFilter !== "all" && r.userId !== userFilter) return false;
      if (statusFilter === "normal" && r.blocked) return false;
      if (statusFilter === "blocked" && !r.blocked) return false;
      if (!q) return true;
      return (
        r.fullName.toLowerCase().includes(q) ||
        r.classLabel.toLowerCase().includes(q) ||
        r.topic.toLowerCase().includes(q) ||
        r.userMessage.toLowerCase().includes(q) ||
        r.assistantReply.toLowerCase().includes(q)
      );
    });
  }, [rows, roleFilter, userFilter, statusFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const pagedRows = filtered.slice(startIdx, startIdx + PAGE_SIZE);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/admin/ai-logs", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        rows?: CrGrChatArchiveRow[];
        stats?: CrGrChatSummaryStats;
        nudgesEnabled?: boolean;
      };
      if (data.ok && data.rows && data.stats) {
        setRows(data.rows);
        setStats(data.stats);
        if (typeof data.nudgesEnabled === "boolean") {
          setNudgesEnabled(data.nudgesEnabled);
        }
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleToggleNudges() {
    if (togglingNudges) return;
    const nextValue = !nudgesEnabled;
    setTogglingNudges(true);
    setNudgeError(null);
    setNudgesEnabled(nextValue);
    try {
      const res = await fetch("/api/admin/ai-logs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nudgesEnabled: nextValue }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        nudgesEnabled?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        setNudgesEnabled(!nextValue);
        setNudgeError(data?.error ?? "Could not save nudge setting.");
        return;
      }
      setNudgesEnabled(Boolean(data.nudgesEnabled));
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("awkum:nudges-updated", {
            detail: { enabled: Boolean(data.nudgesEnabled) },
          })
        );
      }
    } catch {
      setNudgesEnabled(!nextValue);
      setNudgeError("Network error updating nudge setting.");
    } finally {
      setTogglingNudges(false);
    }
  }

  return (
    <div className="space-y-4 sm:space-y-6 min-w-0 max-w-full overflow-x-hidden">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
              Super Admin CR &amp; GR AI Chat Archive
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
              <Lock className="w-3 h-3" />
              Preserved &amp; Non-Deletable
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Every CR and GR conversation is preserved here permanently — even if a user clears their local chat history. Hidden from CR, GR, and standard Admin accounts.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
          className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-60 px-4 text-xs sm:text-sm font-bold text-white shadow-xs shrink-0 cursor-pointer"
        >
          <RefreshCw
            className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
          />
          Refresh Logs
        </button>
      </div>

      {/* Data-Driven Floating Bot Nudges Toggle */}
      <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-orange-200/80 bg-gradient-to-r from-[#fffaf5] to-white">
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-orange-600 shrink-0" />
            <span>Data-Driven Floating Bot Nudges</span>
          </p>
          <p className="text-xs text-slate-600 leading-relaxed">
            Show live rotating payment &amp; registration nudge quotes above the floating bot icon (e.g., pending students or due PKR).
          </p>
          {nudgeError && (
            <p className="text-xs font-semibold text-rose-700">{nudgeError}</p>
          )}
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={nudgesEnabled}
          disabled={togglingNudges}
          onClick={() => void handleToggleNudges()}
          className={`self-start sm:self-center inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-extrabold transition-colors cursor-pointer shrink-0 ${
            nudgesEnabled
              ? "border-emerald-300 bg-emerald-50 text-emerald-800"
              : "border-slate-300 bg-slate-100 text-slate-700"
          }`}
        >
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              nudgesEnabled ? "bg-emerald-600" : "bg-slate-400"
            }`}
          />
          <span>{nudgesEnabled ? "Nudges ON" : "Nudges OFF"}</span>
        </button>
      </Card>

      {/* Summary Stats (Clean Stacked on Mobile, 3-Column on sm+) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="p-3.5 sm:p-4 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-orange-600 shrink-0">
            <Bot className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">
              Logged CR/GR Turns
            </p>
            <p className="text-xl font-extrabold text-slate-900">
              {stats.totalTurns}
            </p>
          </div>
        </Card>

        <Card className="p-3.5 sm:p-4 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">
              Unique CR/GR Accounts
            </p>
            <p className="text-xl font-extrabold text-slate-900">
              {stats.uniqueUsers}
            </p>
          </div>
        </Card>

        <Card className="p-3.5 sm:p-4 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">
              Guardrail / Off-Topic Blocks
            </p>
            <p className="text-xl font-extrabold text-slate-900">
              {stats.blockedCount}
            </p>
          </div>
        </Card>
      </div>

      {/* Top Recurring Question Themes */}
      {stats.topTopics.length > 0 && (
        <Card className="p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
            <Sparkles className="w-3.5 h-3.5 text-orange-600" />
            <span>Top Recurring CR &amp; GR Question Patterns</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {stats.topTopics.map((item) => (
              <span
                key={item.topic}
                className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-800"
              >
                <span>{item.topic}</span>
                <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-orange-700 border border-orange-200">
                  {item.count}
                </span>
              </span>
            ))}
          </div>
        </Card>
      )}

      {/* Search & Filters (Clean Full-Width Mobile Stack, Multi-Column Desktop) */}
      <Card className="p-3.5 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search name, message, reply, topic..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              className="pl-10"
            />
          </div>

          <Select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as "all" | "cr" | "gr");
              setCurrentPage(1);
            }}
          >
            <option value="all">All Roles (CR &amp; GR)</option>
            <option value="cr">CR Only</option>
            <option value="gr">GR Only</option>
          </Select>

          <Select
            value={userFilter}
            onChange={(e) => {
              setUserFilter(e.target.value);
              setCurrentPage(1);
            }}
          >
            <option value="all">All CR/GR Accounts</option>
            {userOptions.map((u) => (
              <option key={u.userId} value={u.userId}>
                {u.label}
              </option>
            ))}
          </Select>

          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(
                e.target.value as "all" | "normal" | "blocked"
              );
              setCurrentPage(1);
            }}
          >
            <option value="all">All Statuses</option>
            <option value="normal">Normal Replies</option>
            <option value="blocked">Guardrail Blocked</option>
          </Select>
        </div>
      </Card>

      {/* Conversation List (5 per page, Clean Mobile Stack) */}
      {pagedRows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          No CR/GR AI chat logs match the current filters yet.
        </Card>
      ) : (
        <div className="space-y-3.5">
          {pagedRows.map((row) => (
            <Card
              key={row.id}
              className="p-4 space-y-3 overflow-hidden min-w-0"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-[#efe7dc] pb-2.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase shrink-0 ${
                      row.role === "gr"
                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                        : "bg-orange-50 text-orange-700 border border-orange-200"
                    }`}
                  >
                    {row.role}
                  </span>
                  <span className="text-sm font-bold text-slate-900 break-words">
                    {row.fullName}
                  </span>
                  <span className="text-xs text-slate-500 break-words">
                    · {row.classLabel}
                  </span>
                  <span className="rounded-full bg-[#faf8f5] border border-[#e7dfd4] px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                    {row.topic}
                  </span>
                  {row.blocked && (
                    <span className="rounded-full bg-red-50 border border-red-200 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                      Blocked ({row.violationType || "Guardrail"})
                    </span>
                  )}
                </div>

                <div className="text-[11px] sm:text-xs text-slate-500 font-mono-code shrink-0">
                  {formatPktDateTime(row.at)} · {row.provider}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs sm:text-sm min-w-0">
                <div className="rounded-xl bg-[#faf8f5] border border-[#e7dfd4] p-3 min-w-0">
                  <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    {row.fullName} ({row.role.toUpperCase()})
                  </p>
                  <p className="text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                    {row.userMessage}
                  </p>
                </div>

                <div className="rounded-xl bg-white border border-[#e7dfd4] p-3 min-w-0">
                  <p className="text-[10.5px] font-bold uppercase tracking-wide text-orange-700 mb-1">
                    {row.role === "gr" ? "GR AI Assistant" : "CR AI Assistant"}
                  </p>
                  <p className="text-slate-700 whitespace-pre-wrap break-words leading-relaxed">
                    {row.assistantReply}
                  </p>
                </div>
              </div>
            </Card>
          ))}

          {/* 5-Per-Page Pagination Controls */}
          <Card className="p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs font-medium text-slate-600 text-center sm:text-left">
              Showing {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, filtered.length)} of{" "}
              {filtered.length} conversations (Page {safePage} of {totalPages})
            </p>

            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="min-h-[36px] px-2.5 rounded-lg border border-[#dfd7cb] bg-white text-xs font-semibold text-slate-700 hover:border-orange-300 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>

              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter(
                  (page) =>
                    page === 1 ||
                    page === totalPages ||
                    Math.abs(page - safePage) <= 1
                )
                .map((page, idx, arr) => {
                  const prevPage = arr[idx - 1];
                  const showEllipsis = prevPage !== undefined && page - prevPage > 1;
                  return (
                    <span key={page} className="inline-flex items-center gap-1.5">
                      {showEllipsis && (
                        <span className="px-1 text-xs text-slate-400">…</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setCurrentPage(page)}
                        className={`min-h-[36px] min-w-[36px] px-2.5 rounded-lg border text-xs font-bold cursor-pointer ${
                          page === safePage
                            ? "border-orange-600 bg-orange-600 text-white"
                            : "border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300"
                        }`}
                      >
                        {page}
                      </button>
                    </span>
                  );
                })}

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[36px] px-2.5 rounded-lg border border-[#dfd7cb] bg-white text-xs font-semibold text-slate-700 hover:border-orange-300 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
