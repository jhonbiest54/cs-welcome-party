import type { Metadata } from "next";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CrApplyForm } from "@/components/cr/CrApplyForm";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function CrApplyPage() {
  let adminContactPhone = "03341043109";
  try {
    const admin = createSupabaseAdminClient();
    const { data } = await admin
      .from("event_settings")
      .select("admin_contact_phone")
      .eq("id", 1)
      .maybeSingle<{ admin_contact_phone: string }>();
    if (data?.admin_contact_phone) {
      adminContactPhone = data.admin_contact_phone;
    }
  } catch {
    adminContactPhone = "03341043109";
  }

  return <CrApplyForm adminContactPhone={adminContactPhone} />;
}
