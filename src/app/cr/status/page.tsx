import type { Metadata } from "next";
import {
  Clock,
  Phone,
  MessageCircle,
  Wallet,
  ShieldAlert,
  LogOut,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CrOwnFeeForm } from "@/components/cr/CrOwnFeeForm";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

function toWhatsAppDigits(localPhone: string): string {
  const digits = localPhone.replace(/\D/g, "");
  if (digits.startsWith("03")) return `92${digits.slice(1)}`;
  return digits;
}

export default async function CrStatusPage() {
  const profile = await requireStaffPage(["cr", "gr"], {
    allowCrWaitlistStatus: true,
  });

  if (profile.onboarding_status === "active" && profile.active) {
    redirect("/cr");
  }

  const admin = createSupabaseAdminClient();
  const [{ data: settings }, { data: accounts }] = await Promise.all([
    admin
      .from("event_settings")
      .select("admin_contact_phone, fee_amount")
      .eq("id", 1)
      .maybeSingle<{ admin_contact_phone: string; fee_amount: number }>(),
    admin
      .from("payment_accounts")
      .select("id, method, label, account_title, account_number, bank_name")
      .eq("active", true)
      .order("sort_order", { ascending: true }),
  ]);

  const adminPhone = settings?.admin_contact_phone ?? "03341043109";
  const feeAmount = settings?.fee_amount ?? 2000;
  const waPhone = toWhatsAppDigits(adminPhone);
  const waText = encodeURIComponent(
    `Assalam-o-Alaikum Admin, I applied as ${profile.role.toUpperCase()} (${profile.full_name}, ${profile.assigned_program?.toUpperCase()} Sem ${profile.assigned_semester}-${profile.assigned_section}, ${profile.phone ?? profile.email}). Please review my account.`
  );

  const stage = profile.onboarding_status;

  return (
    <main className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 flex items-center justify-center px-4 py-8 sm:px-6">
      <div className="w-full max-w-2xl rounded-3xl border border-[#e7dfd4] bg-white p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#efe9e0]">
          <div className="flex items-center gap-2.5">
            {stage === "pending_approval" && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 font-mono-code text-xs font-semibold text-amber-800">
                <Clock className="h-3.5 w-3.5" />
                ON WAITING LIST
              </span>
            )}
            {stage === "fee_required" && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-300 bg-orange-50 px-3 py-1 font-mono-code text-xs font-semibold text-orange-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                APPROVED · FEE REQUIRED
              </span>
            )}
            {stage === "fee_submitted" && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-300 bg-sky-50 px-3 py-1 font-mono-code text-xs font-semibold text-sky-800">
                <Wallet className="h-3.5 w-3.5" />
                FEE UNDER REVIEW
              </span>
            )}
            {stage === "rejected" && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-rose-50 px-3 py-1 font-mono-code text-xs font-semibold text-rose-800">
                <ShieldAlert className="h-3.5 w-3.5" />
                APPLICATION DECLINED
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/cr/status"
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[#dfd7cb] hover:border-orange-400 px-3 text-xs font-semibold text-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </Link>
            <form action="/api/auth/logout" method="POST">
              <button
                type="submit"
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[#dfd7cb] hover:border-slate-400 px-3 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </form>
          </div>
        </div>

        {stage === "pending_approval" && (
          <div className="space-y-2.5">
            <h1 className="text-2xl font-bold text-slate-900">
              You Are on the CR / GR Waiting List
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Your details have been received. To prevent unauthorized students
              from opening CR/GR cash portals, an administrator must manually
              verify and approve your account. Once approved, you will pay your
              own party fee ({feeAmount} PKR) to activate your Cash Desk and
              generate your personal Entry Pass.
            </p>
          </div>
        )}

        {stage === "fee_required" && (
          <div className="space-y-4">
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-slate-900">
                Account Approved — Pay Your Party Fee to Unlock
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Your {profile.role.toUpperCase()} status is approved! Before your
                CR/GR Cash Desk opens, send your own party fee (
                <span className="font-mono-code font-bold text-orange-700">
                  {feeAmount} PKR
                </span>
                ) to one of the official accounts below and upload your receipt
                so your personal Pass Card is issued and your portal unlocks.
              </p>
            </div>

            <CrOwnFeeForm feeAmount={feeAmount} accounts={accounts ?? []} />
          </div>
        )}

        {stage === "fee_submitted" && (
          <div className="space-y-2.5">
            <h1 className="text-2xl font-bold text-slate-900">
              Party Fee Under Verification
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Your fee receipt has been logged. As soon as an admin confirms your
              payment, your personal Entry Pass will be issued and your CR/GR
              Cash Desk will unlock automatically.
            </p>
          </div>
        )}

        {stage === "rejected" && (
          <div className="space-y-2.5">
            <h1 className="text-2xl font-bold text-slate-900">
              CR / GR Application Not Approved
            </h1>
            <p className="text-sm text-rose-700 leading-relaxed">
              {profile.reject_reason ||
                "Your CR/GR application was declined. If this was a mistake or you are a regular student, please register via the main student portal or contact the administrator."}
            </p>
          </div>
        )}

        <div className="rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <span className="text-slate-500 uppercase tracking-wider">
              Applicant
            </span>
            <p className="text-sm font-semibold text-slate-900 mt-0.5">
              {profile.full_name}
            </p>
          </div>
          <div>
            <span className="text-slate-500 uppercase tracking-wider">
              Role &amp; Class
            </span>
            <p className="font-mono-code text-sm text-orange-700 font-semibold uppercase mt-0.5">
              {profile.role} · {profile.assigned_program} Sem{" "}
              {profile.assigned_semester}-{profile.assigned_section}
            </p>
          </div>
          <div>
            <span className="text-slate-500 uppercase tracking-wider">
              Mobile
            </span>
            <p className="font-mono-code text-slate-800 mt-0.5">
              {profile.phone ?? "—"}
            </p>
          </div>
          <div>
            <span className="text-slate-500 uppercase tracking-wider">
              Email
            </span>
            <p className="font-mono-code text-slate-800 truncate mt-0.5">
              {profile.email}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-orange-200 bg-orange-50/80 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-wider text-orange-700">
              Manual Approval &amp; Fee Confirmation Desk
            </p>
            <p className="text-sm text-slate-900 font-semibold">
              Contact Administrator:{" "}
              <span className="font-mono-code text-orange-700">
                {adminPhone}
              </span>
            </p>
            <p className="text-xs text-slate-600">
              Message or call directly for fast manual verification.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 shrink-0">
            <a
              href={`tel:${adminPhone}`}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-orange-300 bg-white hover:bg-orange-50 px-4 py-2 text-sm font-semibold text-orange-700 transition-colors"
            >
              <Phone className="h-4 w-4" />
              Call
            </a>
            <a
              href={`https://wa.me/${waPhone}?text=${waText}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 py-2 text-sm font-semibold text-white transition-colors"
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp Admin
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
