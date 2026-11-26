import type { Metadata } from "next";
import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getCrStats } from "@/lib/cr/stats";
import { CrCashDesk } from "@/components/cr/CrCashDesk";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function CrCashPortalPage() {
  const profile = await requireStaffPage(["cr", "gr"]);

  const admin = createSupabaseAdminClient();
  const [{ data: settings }, stats] = await Promise.all([
    admin
      .from("event_settings")
      .select("fee_amount, cash_submissions_open")
      .eq("id", 1)
      .maybeSingle(),
    getCrStats(profile.user_id),
  ]);

  return (
    <CrCashDesk
      staffName={profile.full_name}
      role={profile.role === "gr" ? "gr" : "cr"}
      assignedProgram={profile.assigned_program ?? "bscs"}
      assignedSemester={profile.assigned_semester ?? 1}
      assignedSection={profile.assigned_section ?? "A"}
      feeAmount={settings?.fee_amount ?? 2000}
      cashOpen={settings?.cash_submissions_open ?? true}
      initialCount={stats.count}
      initialTotalCash={stats.totalCash}
    />
  );
}
