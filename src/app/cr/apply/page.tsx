import type { Metadata } from "next";
import Link from "next/link";
import { Lock, Phone } from "lucide-react";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getCrApplicationsOpen } from "@/lib/settings/app-toggles";
import { CrApplyForm } from "@/components/cr/CrApplyForm";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function CrApplyPage() {
  let adminContactPhone = "03341043109";
  let crApplicationsOpen = false;
  try {
    const admin = createSupabaseAdminClient();
    const [{ data }, appsOpen] = await Promise.all([
      admin
        .from("event_settings")
        .select("admin_contact_phone")
        .eq("id", 1)
        .maybeSingle<{ admin_contact_phone: string }>(),
      getCrApplicationsOpen(),
    ]);
    if (data?.admin_contact_phone) {
      adminContactPhone = data.admin_contact_phone;
    }
    crApplicationsOpen = appsOpen;
  } catch {
    adminContactPhone = "03341043109";
    crApplicationsOpen = false;
  }

  if (!crApplicationsOpen) {
    const waDigits = adminContactPhone.replace(/\D/g, "").replace(/^0/, "92");
    return (
      <main className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid flex items-center justify-center px-4 py-12 text-slate-900">
        <div className="max-w-md w-full rounded-3xl border border-[#e7dfd4] bg-white p-6 sm:p-8 text-center space-y-4 shadow-sm">
          <div className="h-12 w-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
            <Lock className="h-6 w-6 text-amber-600" />
          </div>
          <div className="space-y-1.5">
            <span className="inline-block rounded-full bg-amber-50 border border-amber-200 px-3 py-0.5 font-mono-code text-[10px] font-bold uppercase tracking-wider text-amber-800">
              Self-Application Closed
            </span>
            <h1 className="text-xl font-extrabold text-slate-900">
              CR / GR Applications Are Closed
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              CR &amp; GR self-applications are currently closed by the
              Administrator. Please contact the Administrator directly for manual
              application and account creation.
            </p>
          </div>

          <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3.5 text-xs text-slate-700 space-y-2">
            <p className="font-semibold text-slate-800">
              Administrator Contact: <span className="font-mono-code font-bold">{adminContactPhone}</span>
            </p>
            <a
              href={`https://wa.me/${waDigits}?text=${encodeURIComponent(
                "Assalam-o-Alaikum, I would like to request manual CR/GR account creation for AWKUM CS Party 2026."
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 text-xs font-bold text-white transition-colors"
            >
              <Phone className="h-3.5 w-3.5" />
              Contact Administrator on WhatsApp
            </a>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <Link
              href="/cr/login"
              className="min-h-[44px] flex-1 inline-flex items-center justify-center rounded-xl bg-orange-600 hover:bg-orange-500 px-4 text-sm font-bold text-white"
            >
              CR Portal Login
            </Link>
            <Link
              href="/"
              className="min-h-[44px] flex-1 inline-flex items-center justify-center rounded-xl border border-[#dfd7cb] bg-white px-4 text-sm font-semibold text-slate-700 hover:border-orange-300"
            >
              Back Home
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return <CrApplyForm adminContactPhone={adminContactPhone} />;
}
