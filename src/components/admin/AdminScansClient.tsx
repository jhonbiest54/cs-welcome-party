"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { QrCode, RefreshCw } from "lucide-react";
import { Button, Card } from "@/components/ui";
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

export function AdminScansClient({
  initialScans,
  checkedInCount,
  approvedCount,
}: {
  initialScans: ScanLogViewItem[];
  checkedInCount: number;
  approvedCount: number;
}) {
  const router = useRouter();
  const [liveConnected, setLiveConnected] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  function handleRefresh() {
    setRefreshing(true);
    router.refresh();
    setTimeout(() => setRefreshing(false), 600);
  }

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel("admin-scan-logs")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "scan_logs" },
        () => {
          router.refresh();
        }
      )
      .subscribe((status) => {
        setLiveConnected(status === "SUBSCRIBED");
      });

    return () => {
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

        <Button
          type="button"
          variant="secondary"
          size="md"
          loading={refreshing}
          onClick={handleRefresh}
        >
          <RefreshCw className="h-4 w-4" />
          Refresh Feed
        </Button>
      </div>

      <Card className="overflow-hidden">
        <div className="divide-y divide-[#ede4d8]">
          {initialScans.map((s) => (
            <div
              key={s.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm"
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
                  Scanned: {new Date(s.scanned_at).toLocaleString()}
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
      </Card>
    </div>
  );
}
