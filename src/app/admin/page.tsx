import Link from "next/link";
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock,
  Download,
  QrCode,
  Users,
} from "lucide-react";
import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getEventFinanceSummary } from "@/lib/admin/expenses";
import { Card } from "@/components/ui";
import { StaleCardsBanner } from "@/components/admin/StaleCardsBanner";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const profile = await requireStaffPage(["admin", "super_admin"]);
  const isSuperAdmin = profile.role === "super_admin";
  const admin = createSupabaseAdminClient();

  const [
    { data: registrations },
    { data: handovers },
    { data: crTransfers },
    { data: passes },
    { data: settings },
    { count: pendingCrCount },
    financeSummary,
  ] = await Promise.all([
    admin.from("registrations").select("status, pay_method, amount, photo_path"),
    admin.from("cash_handovers").select("amount"),
    admin.from("cr_transfers").select("amount, transfer_method, status"),
    admin.from("passes").select("checked_in, card_version, revoked"),
    admin.from("event_settings").select("card_version, fee_amount, event_title").eq("id", 1).single(),
    admin
      .from("staff_profiles")
      .select("*", { count: "exact", head: true })
      .in("role", ["cr", "gr"])
      .in("onboarding_status", ["pending_approval", "fee_submitted"]),
    getEventFinanceSummary(),
  ]);

  const regs = registrations ?? [];
  const handoverList = handovers ?? [];
  const transferList = crTransfers ?? [];
  const passList = passes ?? [];
  const targetCardVersion = settings?.card_version ?? 1;

  const nonRejected = regs.filter((r) => r.status !== "rejected");
  const pendingCount = regs.filter((r) => r.status === "pending").length;
  const resubmitCount = regs.filter((r) => r.status === "resubmit").length;
  const approvedCount = regs.filter((r) => r.status === "approved").length;
  const checkedInCount = passList.filter((p) => p.checked_in).length;
  const staleCount = passList.filter(
    (p) => !p.revoked && p.card_version < targetCardVersion
  ).length;

  const studentOnlineCollected = nonRejected
    .filter((r) => r.pay_method !== "cash")
    .reduce((acc, r) => acc + r.amount, 0);
  const crOnlineSettled = transferList
    .filter((t) => t.status === "approved" && t.transfer_method !== "cash")
    .reduce((acc, t) => acc + t.amount, 0);
  const onlineCollectedTotal = studentOnlineCollected + crOnlineSettled;

  const crCashCollectedTotal = nonRejected
    .filter((r) => r.pay_method === "cash")
    .reduce((acc, r) => acc + r.amount, 0);
  const crCashHandoversOnly = transferList
    .filter((t) => t.status === "approved" && t.transfer_method === "cash")
    .reduce((acc, t) => acc + t.amount, 0);
  const cashApprovedTotal = nonRejected
    .filter((r) => r.pay_method === "cash" && r.status === "approved")
    .reduce((acc, r) => acc + r.amount, 0);
  const totalCrSettled = Math.max(
    handoverList.reduce((acc, h) => acc + h.amount, 0),
    crCashHandoversOnly + crOnlineSettled,
    cashApprovedTotal
  );
  const physicalCashHandedOver = Math.max(0, totalCrSettled - crOnlineSettled);
  const cashOutstanding = Math.max(0, crCashCollectedTotal - totalCrSettled);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            {isSuperAdmin ? "Super Admin Overview" : "Admin Overview"}
          </h1>
          <p className="text-sm text-slate-600">
            {settings?.event_title ?? "CS Welcome & Farewell Party 2026"} · Fee{" "}
            {(settings?.fee_amount ?? 2000).toLocaleString()} PKR
          </p>
        </div>

        <a
          href="/api/admin/export"
          className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm"
        >
          <Download className="h-4 w-4" />
          Download Excel Report
        </a>
      </div>

      {isSuperAdmin && <StaleCardsBanner staleCount={staleCount} />}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card className="p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Pending Queue</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900">
            {pendingCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            +{resubmitCount} resubmit requested
          </p>
        </Card>

        <Card className="p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Approved Passes</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900">
            {approvedCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {nonRejected.length} total active entries
          </p>
        </Card>

        <Card className="p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Checked In</span>
            <QrCode className="h-4 w-4 text-orange-600" />
          </div>
          <p className="mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900">
            {checkedInCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">Gate entries verified</p>
        </Card>

        <Card className="p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>CR Queue</span>
            <Users className="h-4 w-4 text-orange-600" />
          </div>
          <p className="mt-2 text-2xl sm:text-3xl font-extrabold text-slate-900">
            {pendingCrCount ?? 0}
          </p>
          <p className="text-xs text-slate-500 mt-1">Awaiting review/activation</p>
        </Card>
      </div>

      {/* Financial Reconciliation */}
      <Card className="p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Banknote className="h-5 w-5 text-orange-600" />
            Financial Summary (Non-Rejected)
          </h2>
          <Link
            href="/admin/cash"
            className="text-xs font-bold text-orange-700 hover:text-orange-600 inline-flex items-center gap-1"
          >
            Cash Ledger <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 sm:p-4 min-w-0 flex flex-col justify-between">
            <p className="text-[11px] sm:text-xs font-medium text-slate-600 leading-snug">
              Online (JazzCash / EP)
            </p>
            <p className="mt-1.5 text-[15px] sm:text-xl font-extrabold text-blue-700 whitespace-nowrap tabular-nums">
              {onlineCollectedTotal.toLocaleString()}
              <span className="ml-1 text-[10.5px] sm:text-xs font-bold">PKR</span>
            </p>
            <p className="text-[10.5px] sm:text-[11px] text-slate-500 mt-1 leading-snug">
              Verified JazzCash, EasyPaisa &amp; Bank
            </p>
          </div>
          <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 sm:p-4 min-w-0 flex flex-col justify-between">
            <p className="text-[11px] sm:text-xs font-medium text-slate-600 leading-snug">
              Physical Cash In
            </p>
            <p className="mt-1.5 text-[15px] sm:text-xl font-extrabold text-emerald-700 whitespace-nowrap tabular-nums">
              {physicalCashHandedOver.toLocaleString()}
              <span className="ml-1 text-[10.5px] sm:text-xs font-bold">PKR</span>
            </p>
            <p className="text-[10.5px] sm:text-[11px] text-slate-500 mt-1 leading-snug">
              Excludes JazzCash, EasyPaisa &amp; Bank
            </p>
          </div>
          <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 sm:p-4 min-w-0 flex flex-col justify-between">
            <p className="text-[11px] sm:text-xs font-medium text-slate-600 leading-snug">
              CR &amp; GR Intake
            </p>
            <p className="mt-1.5 text-[15px] sm:text-xl font-extrabold text-slate-900 whitespace-nowrap tabular-nums">
              {crCashCollectedTotal.toLocaleString()}
              <span className="ml-1 text-[10.5px] sm:text-xs font-bold">PKR</span>
            </p>
            <p className="text-[10.5px] sm:text-[11px] text-slate-500 mt-1 leading-snug">
              Settled: {totalCrSettled.toLocaleString()} PKR
            </p>
          </div>
          <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 sm:p-4 min-w-0 flex flex-col justify-between">
            <p className="text-[11px] sm:text-xs font-medium text-slate-600 leading-snug">
              Pending Due
            </p>
            <p className="mt-1.5 text-[15px] sm:text-xl font-extrabold text-orange-700 whitespace-nowrap tabular-nums">
              {cashOutstanding.toLocaleString()}
              <span className="ml-1 text-[10.5px] sm:text-xs font-bold">PKR</span>
            </p>
            <p className="text-[10.5px] sm:text-[11px] text-slate-500 mt-1 leading-snug">
              Awaiting cash or online slip
            </p>
          </div>
        </div>

        {/* Net Event Balance & Expenses Strip */}
        <div className="border-t border-[#ede4d8] pt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
              Net Event Balance &amp; Party Expenses
            </p>
            <Link
              href="/admin/expenses"
              className="text-xs font-bold text-orange-700 hover:text-orange-600 inline-flex items-center gap-1"
            >
              Manage Expenses <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 sm:p-3.5 min-w-0">
              <p className="text-[11px] font-medium text-slate-600">Paid Expenses</p>
              <p className="mt-1 text-[14px] sm:text-lg font-extrabold text-slate-900 whitespace-nowrap tabular-nums">
                {financeSummary.totalPaidExpenses.toLocaleString()}
                <span className="ml-1 text-[10px] font-bold">PKR</span>
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                Planned: {financeSummary.plannedExpenses.toLocaleString()} PKR
              </p>
            </div>

            <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 sm:p-3.5 min-w-0">
              <p className="text-[11px] font-medium text-slate-600">Net Cash in Hand</p>
              <p
                className={`mt-1 text-[14px] sm:text-lg font-extrabold whitespace-nowrap tabular-nums ${
                  financeSummary.netCashInHand >= 0 ? "text-emerald-700" : "text-rose-700"
                }`}
              >
                {financeSummary.netCashInHand.toLocaleString()}
                <span className="ml-1 text-[10px] font-bold">PKR</span>
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                Cash Out: {financeSummary.cashPaidExpenses.toLocaleString()} PKR
              </p>
            </div>

            <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 sm:p-3.5 min-w-0">
              <p className="text-[11px] font-medium text-slate-600">Net Online Balance</p>
              <p
                className={`mt-1 text-[14px] sm:text-lg font-extrabold whitespace-nowrap tabular-nums ${
                  financeSummary.netOnlineBalance >= 0 ? "text-blue-700" : "text-rose-700"
                }`}
              >
                {financeSummary.netOnlineBalance.toLocaleString()}
                <span className="ml-1 text-[10px] font-bold">PKR</span>
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                Online Out: {financeSummary.onlinePaidExpenses.toLocaleString()} PKR
              </p>
            </div>

            <div
              className={`rounded-2xl border p-3 sm:p-3.5 min-w-0 ${
                financeSummary.netSurplusDeficit >= 0
                  ? "border-emerald-200 bg-emerald-50/50"
                  : "border-rose-200 bg-rose-50/60"
              }`}
            >
              <p className="text-[11px] font-medium text-slate-600">
                Net {financeSummary.netSurplusDeficit >= 0 ? "Surplus" : "Deficit"}
              </p>
              <p
                className={`mt-1 text-[14px] sm:text-lg font-extrabold whitespace-nowrap tabular-nums ${
                  financeSummary.netSurplusDeficit >= 0 ? "text-emerald-800" : "text-rose-800"
                }`}
              >
                {financeSummary.netSurplusDeficit.toLocaleString()}
                <span className="ml-1 text-[10px] font-bold">PKR</span>
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                Verified Inflow − Paid Out
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* Quick Navigation Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Link href="/admin/registrations?status=pending">
          <Card className="p-5 hover:border-orange-300 transition-colors flex items-center justify-between gap-4">
            <div>
              <p className="font-bold text-slate-900">
                Review Pending Registrations ({pendingCount})
              </p>
              <p className="text-xs text-slate-600 mt-1">
                Verify receipts, inspect portraits, batch-approve passes, or
                request resubmission.
              </p>
            </div>
            <ArrowRight className="h-5 w-5 text-orange-600 shrink-0" />
          </Card>
        </Link>

        <Link href="/admin/cash">
          <Card className="p-5 hover:border-orange-300 transition-colors flex items-center justify-between gap-4">
            <div>
              <p className="font-bold text-slate-900">
                CR &amp; GR Cash Handover Reconciliation
              </p>
              <p className="text-xs text-slate-600 mt-1">
                Record cash received from CRs &amp; GRs and batch-approve
                photo-complete cash students.
              </p>
            </div>
            <ArrowRight className="h-5 w-5 text-orange-600 shrink-0" />
          </Card>
        </Link>
      </div>
    </div>
  );
}
