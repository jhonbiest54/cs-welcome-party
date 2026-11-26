import type { Metadata } from "next";
import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { GateScannerClient } from "@/components/scanner/GateScannerClient";

export const metadata: Metadata = {
  title: "Gate Scanner | AWKUM CS Party 2026",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function ScannerPage() {
  const profile = await requireStaffPage(["scanner"]);
  const admin = createSupabaseAdminClient();
  const { data: settings } = await admin
    .from("event_settings")
    .select("event_title, scanner_enabled, strict_qr_only")
    .eq("id", 1)
    .single();

  return (
    <GateScannerClient
      staffName={profile.full_name}
      eventTitle={settings?.event_title ?? "CS Welcome & Farewell Party 2026"}
      scannerEnabled={Boolean(settings?.scanner_enabled)}
      strictQrOnly={Boolean(settings?.strict_qr_only)}
    />
  );
}
