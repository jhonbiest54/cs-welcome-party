import type { Metadata } from "next";
import Link from "next/link";
import { Lock } from "lucide-react";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CrApplyForm } from "@/components/cr/CrApplyForm";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function CrApplyPage() {
  let adminContactPhone = "03341043109";
  let registrationOpen = true;
  try {
    const admin = createSupabaseAdminClient();
    const { data } = await admin
      .from("event_settings")
      .select("admin_contact_phone, registration_open")
      .eq("id", 1)
      .maybeSingle<{ admin_contact_phone: string; registration_open: boolean }>();
    if (data?.admin_contact_phone) {
      adminContactPhone = data.admin_contact_phone;
    }
    if (data && typeof data.registration_open === "boolean") {
      registrationOpen = data.registration_open;
    }
  } catch {
    adminContactPhone = "03341043109";
  }

  if (!registrationOpen) {
    return (
      <main className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid flex items-center justify-center px-4 py-12 text-slate-900">
        <div className="max-w-md w-full rounded-3xl border border-[#e7dfd4] bg-white p-6 sm:p-8 text-center space-y-4 shadow-sm">
          <div className="h-12 w-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
            <Lock className="h-6 w-6 text-rose-600" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Intake Closed During Event
          </h1>
          <p className="text-sm text-slate-600">
            New registrations and CR/GR applications are currently closed. If you
            already have an account, sign in below.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <Link
              href="/login"
              className="min-h-[44px] flex-1 inline-flex items-center justify-center rounded-xl bg-orange-600 hover:bg-orange-500 px-4 text-sm font-bold text-white"
            >
              Portal Login
            </Link>
            <Link
              href="/"
              className="min-h-[44px] flex-1 inline-flex items-center justify-center rounded-xl border border-[#dfd7cb] bg-white px-4 text-sm font-semibold text-slate-700"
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
