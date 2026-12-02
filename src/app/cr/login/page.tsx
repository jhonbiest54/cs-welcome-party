import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getCrApplicationsOpen } from "@/lib/settings/app-toggles";
import { CrLoginCard } from "@/components/cr/CrLoginCard";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function CrLoginPage() {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr"],
    requireAdminAal2: false,
    allowCrWaitlistStatus: true,
  });

  if (session.ok) {
    if (
      session.profile.onboarding_status === "active" &&
      session.profile.active
    ) {
      redirect("/cr");
    }
    redirect("/cr/status");
  }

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

  return (
    <CrLoginCard
      adminContactPhone={adminContactPhone}
      crApplicationsOpen={crApplicationsOpen}
    />
  );
}
