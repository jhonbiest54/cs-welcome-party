"use client";

import { useState } from "react";
import { Activity, Download, Search } from "lucide-react";
import { Card, Input, LoadMoreControls, Select } from "@/components/ui";
import type { ActivityLogRow } from "@/lib/admin/activity-log";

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

export function ActivityLogClient({
  rows,
}: {
  rows: ActivityLogRow[];
}) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [visibleCount, setVisibleCount] = useState(8);
  const PAGE_STEP = 8;

  const filtered = rows.filter((r) => {
    if (category !== "all" && r.category !== category) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.summary.toLowerCase().includes(q) ||
      r.action.toLowerCase().includes(q) ||
      r.actorName.toLowerCase().includes(q) ||
      r.details.toLowerCase().includes(q)
    );
  });

  const visibleRows = filtered.slice(0, visibleCount);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">
            Super Admin Change &amp; Activity Log
          </h1>
          <p className="text-sm text-slate-600">
            Live audit history of staff actions, settlements, approvals,
            settings changes, and announcements ({rows.length} records).
          </p>
        </div>

        <a
          href="/api/admin/activity/export"
          className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-700 px-4 text-xs sm:text-sm font-bold text-white shadow-xs shrink-0"
        >
          <Download className="h-4 w-4" />
          Export Activity (.xlsx)
        </a>
      </div>

      <Card className="p-3.5 sm:p-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="sm:col-span-2 relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Search action, CR, email, amount, or Reg ID..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleCount(PAGE_STEP);
              }}
              className="pl-10"
            />
          </div>
          <Select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setVisibleCount(PAGE_STEP);
            }}
          >
            <option value="all">All Categories</option>
            <option value="finance">Finance &amp; Settlements</option>
            <option value="staff">Staff &amp; CR Accounts</option>
            <option value="registrations">Student Intake</option>
            <option value="notices">Announcements</option>
            <option value="settings">Event Settings</option>
          </Select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <Card className="p-6 text-center text-xs text-slate-500">
          No matching activity records found.
        </Card>
      ) : (
        <div className="space-y-2.5">
          {visibleRows.map((r) => (
            <div
              key={`${r.id}-${r.action}`}
              className="relative isolate overflow-hidden [contain:layout_paint] [transform:translateZ(0)] w-full rounded-2xl border border-[#e7dfd4] bg-white p-3.5 shadow-2xs space-y-1.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <Activity className="h-3.5 w-3.5 text-orange-600 shrink-0" />
                  <span className="rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase text-orange-800 shrink-0">
                    {r.category}
                  </span>
                  <span className="font-mono-code text-[10px] text-slate-500 truncate max-w-[160px] sm:max-w-none">
                    {r.action}
                  </span>
                </div>
                <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                  {formatPktDateTime(r.at)} PKT
                </span>
              </div>

              <p className="text-sm font-bold text-slate-900 break-words">
                {r.summary}
              </p>
              <p className="text-[11px] text-slate-600 break-words">
                By <strong>{r.actorName}</strong> ({r.actorRole})
              </p>
              {r.details && (
                <p className="font-mono-code text-[11px] text-slate-500 break-all">
                  {r.details}
                </p>
              )}
            </div>
          ))}

          <LoadMoreControls
            totalItems={filtered.length}
            visibleCount={visibleCount}
            step={PAGE_STEP}
            onLoadMore={() => setVisibleCount((v) => v + PAGE_STEP)}
            onShowAll={() => setVisibleCount(filtered.length)}
          />
        </div>
      )}
    </div>
  );
}
