"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, QrCode, RefreshCw, Users } from "lucide-react";
import { Button, Card, LoadMoreControls } from "@/components/ui";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export interface ScanLogViewItem {
  id: number;
  scanned_at: string;
  synced_at: string;
  scan_mode: string;
  status: string;
  identifier: string;
  details: string | null;
  reg_id: string | null;
  student_name: string | null;
  staff_name: string | null;
}

export interface ScannerBreakdownItem {
  staffId: string;
  staffName: string;
  email: string;
  valid: number;
  duplicate: number;
  rejected: number;
  total: number;
}

export function AdminScansClient({
  initialScans,
  scannerBreakdown,
  checkedInCount,
  approvedCount,
}: {
  initialScans: ScanLogViewItem[];
  scannerBreakdown: ScannerBreakdownItem[];
  checkedInCount: number;
  approvedCount: number;
}) {
  const router = useRouter();
  const [liveConnected, setLiveConnected] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [visibleCount, setVisibleCount] = useState(8);
  const PAGE_STEP = 8;
  const paginatedScans = initialScans.slice(0, visibleCount);

  function handleRefresh() {
    setRefreshing(true);
    router.refresh();
    setTimeout(() => setRefreshing(false), 600);
  }

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel("admin-scan-logs")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "scan_logs" },
        () => {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            router.refresh();
          }, 250);
        }
      )
      .subscribe((status) => {
        setLiveConnected(status === "SUBSCRIBED");
      });

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [router]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <QrCode className="h-6 w-6 text-orange-600" />
            Live Gate Check-Ins
          </h1>
          <p className="text-sm text-slate-600">
            {checkedInCount} / {approvedCount} approved passes checked in ·{" "}
            <span className="font-semibold text-emerald-700">
              {liveConnected ? "Realtime Connected" : "Polling / Manual"}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href="/api/admin/export"
            className="min-h-[40px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-500 px-3.5 text-xs sm:text-sm font-semibold text-white shadow-xs whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            Export Excel
          </a>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={refreshing}
            onClick={handleRefresh}
            className="min-h-[40px] flex-1 sm:flex-initial px-3.5 text-xs sm:text-sm whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Entries by Scanner Name */}
      <Card className="p-5 space-y-3">
        <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
          <Users className="h-4 w-4 text-orange-600" />
          Entries by Gate Scanner
        </h2>
        {scannerBreakdown.length === 0 ? (
          <p className="text-xs text-slate-500">No gate scanners active yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {scannerBreakdown.map((sc) => (
              <div
                key={sc.staffId}
                className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-4 space-y-2"
              >
                <div>
                  <p className="font-bold text-sm text-slate-900 truncate">
                    {sc.staffName}
                  </p>
                  {sc.email && (
                    <p className="text-[11px] text-slate-500 truncate">
                      {sc.email}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 py-1.5">
                    <p className="font-mono-code font-extrabold text-emerald-700">
                      {sc.valid}
                    </p>
                    <p className="text-[10px] text-emerald-800">Valid</p>
                  </div>
                  <div className="rounded-lg bg-rose-50 border border-rose-200 py-1.5">
                    <p className="font-mono-code font-extrabold text-rose-700">
                      {sc.duplicate}
                    </p>
                    <p className="text-[10px] text-rose-800">Dup</p>
                  </div>
                  <div className="rounded-lg bg-amber-50 border border-amber-200 py-1.5">
                    <p className="font-mono-code font-extrabold text-amber-700">
                      {sc.rejected}
                    </p>
                    <p className="text-[10px] text-amber-800">Rej</p>
                  </div>
                  <div className="rounded-lg bg-white border border-[#e7dfd4] py-1.5">
                    <p className="font-mono-code font-extrabold text-slate-900">
                      {sc.total}
                    </p>
                    <p className="text-[10px] text-slate-600">Total</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="divide-y divide-[#ede4d8]">
          {paginatedScans.map((s) => (
            <div
              key={s.id}
              className="relative isolate overflow-hidden [contain:layout_paint] [transform:translateZ(0)] p-4 flex flex-wrap items-center justify-between gap-3 text-sm bg-white"
            >
              <div className="min-w-0">
                <p className="font-bold text-slate-900">
                  {s.student_name ?? s.identifier}
                  {s.reg_id ? (
                    <span className="ml-2 font-mono-code text-xs text-slate-500">
                      {s.reg_id}
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-slate-500">
                  Mode: {s.scan_mode} · Scanner: {s.staff_name ?? "Gate"} ·
                  Scanned:{" "}
                  {new Date(s.scanned_at).toLocaleString("en-PK", {
                    timeZone: "Asia/Karachi",
                  })}{" "}
                  PKT
                </p>
              </div>

              <span
                className={`rounded-full border px-2.5 py-0.5 font-mono-code text-xs font-bold ${
                  s.status === "VALID"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : s.status === "DUPLICATE"
                      ? "border-rose-200 bg-rose-50 text-rose-800"
                      : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                {s.status}
              </span>
            </div>
          ))}
          {initialScans.length === 0 && (
            <div className="p-6 text-sm text-slate-500">
              No gate scans recorded yet.
            </div>
          )}
        </div>
        {initialScans.length > PAGE_STEP && (
          <div className="px-4 pb-4">
            <LoadMoreControls
              totalItems={initialScans.length}
              visibleCount={visibleCount}
              step={PAGE_STEP}
              onLoadMore={() => setVisibleCount((v) => v + PAGE_STEP)}
              onShowAll={() => setVisibleCount(initialScans.length)}
            />
          </div>
        )}
      </Card>
    </div>
  );
}
