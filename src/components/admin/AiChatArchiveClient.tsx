"use client";

import { useMemo, useState } from "react";
import { Bot, Lock, RefreshCw, Search, ShieldAlert, Sparkles, Users } from "lucide-react";
import { Card, Input, LoadMoreControls, Select } from "@/components/ui";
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

export function AiChatArchiveClient({
  initialRows,
  initialStats,
}: {
  initialRows: CrGrChatArchiveRow[];
  initialStats: CrGrChatSummaryStats;
}) {
  const [rows, setRows] = useState<CrGrChatArchiveRow[]>(initialRows);
  const [stats, setStats] = useState<CrGrChatSummaryStats>(initialStats);
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "cr" | "gr">("all");
  const [userFilter, setUserFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "normal" | "blocked">(
    "all"
  );
  const [visibleCount, setVisibleCount] = useState(12);
  const PAGE_STEP = 12;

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

  const visibleRows = filtered.slice(0, visibleCount);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/admin/ai-logs", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        rows?: CrGrChatArchiveRow[];
        stats?: CrGrChatSummaryStats;
      };
      if (data.ok && data.rows && data.stats) {
        setRows(data.rows);
        setStats(data.stats);
      }
    } finally {
      setRefreshing(false);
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

      {/* Summary Stats (Single Row on Mobile & Desktop) */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Card className="p-2.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-orange-50 border border-orange-200 flex items-center justify-center text-orange-600 shrink-0">
            <Bot className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-xs font-semibold text-slate-500 leading-tight truncate">
              Logged Turns
            </p>
            <p className="text-base sm:text-xl font-extrabold text-slate-900">
              {stats.totalTurns}
            </p>
          </div>
        </Card>

        <Card className="p-2.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
            <Users className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-xs font-semibold text-slate-500 leading-tight truncate">
              CR/GR Users
            </p>
            <p className="text-base sm:text-xl font-extrabold text-slate-900">
              {stats.uniqueUsers}
            </p>
          </div>
        </Card>

        <Card className="p-2.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0">
          <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
            <ShieldAlert className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] sm:text-xs font-semibold text-slate-500 leading-tight truncate">
              Blocked
            </p>
            <p className="text-base sm:text-xl font-extrabold text-slate-900">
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

      {/* Search & Filters (Compact Row Layout on Mobile & Desktop) */}
      <Card className="p-3 sm:p-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2 sm:gap-2.5">
          <div className="relative lg:col-span-5">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search name, message, reply, topic..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleCount(PAGE_STEP);
              }}
              className="pl-10"
            />
          </div>

          <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 lg:col-span-7">
            <Select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value as "all" | "cr" | "gr");
                setVisibleCount(PAGE_STEP);
              }}
              className="text-xs sm:text-sm"
            >
              <option value="all">All Roles</option>
              <option value="cr">CR Only</option>
              <option value="gr">GR Only</option>
            </Select>

            <Select
              value={userFilter}
              onChange={(e) => {
                setUserFilter(e.target.value);
                setVisibleCount(PAGE_STEP);
              }}
              className="text-xs sm:text-sm"
            >
              <option value="all">All Accounts</option>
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
                setVisibleCount(PAGE_STEP);
              }}
              className="text-xs sm:text-sm"
            >
              <option value="all">All Status</option>
              <option value="normal">Normal</option>
              <option value="blocked">Blocked</option>
            </Select>
          </div>
        </div>
      </Card>

      {/* Conversation List */}
      {visibleRows.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          No CR/GR AI chat logs match the current filters yet.
        </Card>
      ) : (
        <div className="space-y-3">
          {visibleRows.map((row) => (
            <Card key={row.id} className="p-3.5 sm:p-4 space-y-3 overflow-hidden min-w-0">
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

              <div className="grid grid-cols-2 gap-2 sm:gap-3 text-[11.5px] sm:text-sm min-w-0">
                <div className="rounded-xl bg-[#faf8f5] border border-[#e7dfd4] p-2.5 sm:p-3 min-w-0">
                  <p className="text-[10px] sm:text-[10.5px] font-bold uppercase tracking-wide text-slate-500 mb-1 truncate">
                    {row.fullName} ({row.role.toUpperCase()})
                  </p>
                  <p className="text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                    {row.userMessage}
                  </p>
                </div>

                <div className="rounded-xl bg-white border border-[#e7dfd4] p-2.5 sm:p-3 min-w-0">
                  <p className="text-[10px] sm:text-[10.5px] font-bold uppercase tracking-wide text-orange-700 mb-1 truncate">
                    {row.role === "gr" ? "GR AI Assistant" : "CR AI Assistant"}
                  </p>
                  <p className="text-slate-700 whitespace-pre-wrap break-words leading-relaxed">
                    {row.assistantReply}
                  </p>
                </div>
              </div>
            </Card>
          ))}

          <LoadMoreControls
            visibleCount={visibleRows.length}
            totalItems={filtered.length}
            step={PAGE_STEP}
            onLoadMore={() => setVisibleCount((c) => c + PAGE_STEP)}
            onShowAll={() => setVisibleCount(filtered.length)}
          />
        </div>
      )}
    </div>
  );
}
