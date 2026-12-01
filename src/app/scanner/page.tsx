import type { Metadata } from "next";
import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  GateScannerClient,
  type RecentScanEntry,
} from "@/components/scanner/GateScannerClient";

export const metadata: Metadata = {
  title: "Gate Scanner | AWKUM CS Party 2026",
  manifest: "/scanner/manifest.webmanifest",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function ScannerPage() {
  const profile = await requireStaffPage(["scanner", "admin", "super_admin"]);
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  const [{ data: authUserRes }, { data: settings }, { data: myScans }] =
    await Promise.all([
      supabase.auth.getUser(),
      admin
        .from("event_settings")
        .select("event_title, scanner_enabled, strict_qr_only")
        .eq("id", 1)
        .single(),
      admin
        .from("scan_logs")
        .select(
          "id, scanned_at, scan_mode, status, identifier, registration_id, client_scan_id"
        )
        .eq("staff_id", profile.user_id)
        .order("scanned_at", { ascending: false })
        .limit(60),
    ]);

  const regIds = Array.from(
    new Set(
      (myScans ?? [])
        .map((s) => s.registration_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const regMap = new Map<
    string,
    {
      reg_id: string;
      full_name: string;
      program: string;
      semester: number;
      section: string;
    }
  >();

  if (regIds.length > 0) {
    const { data: regs } = await admin
      .from("registrations")
      .select("id, reg_id, full_name, program, semester, section")
      .in("id", regIds);
    for (const r of regs ?? []) {
      regMap.set(r.id, r);
    }
  }

  const initialScans: RecentScanEntry[] = (myScans ?? []).map((s) => {
    const reg = s.registration_id ? regMap.get(s.registration_id) : undefined;
    const mappedResult: RecentScanEntry["result"] =
      s.status === "VALID" ||
      s.status === "DUPLICATE" ||
      s.status === "INVALID" ||
      s.status === "NOT_ALLOWED"
        ? s.status
        : s.status === "INSPECT_RESULT"
          ? "INSPECT"
          : "INVALID";

    return {
      id: String(s.id),
      clientScanId: s.client_scan_id ?? undefined,
      regId: reg?.reg_id ?? s.identifier,
      name: reg?.full_name ?? mappedResult,
      classLabel: reg
        ? `${reg.program.toUpperCase()} · Sem ${reg.semester} (${reg.section})`
        : undefined,
      result: mappedResult,
      at: new Date(s.scanned_at).toLocaleTimeString("en-PK", {
        timeZone: "Asia/Karachi",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }),
      scannerName: profile.full_name,
      synced: true,
    };
  });

  const initialStats = {
    valid: (myScans ?? []).filter((s) => s.status === "VALID").length,
    duplicate: (myScans ?? []).filter((s) => s.status === "DUPLICATE").length,
    rejected: (myScans ?? []).filter(
      (s) => s.status === "INVALID" || s.status === "NOT_ALLOWED"
    ).length,
  };

  const userMeta =
    (authUserRes?.user?.user_metadata as Record<string, unknown> | undefined) ??
    {};
  const onboardingSeen = Boolean(userMeta.onboarding_seen);

  return (
    <GateScannerClient
      staffName={profile.full_name}
      eventTitle={settings?.event_title ?? "AWKUM CS Welcome & Farewell Party 2026"}
      scannerEnabled={Boolean(settings?.scanner_enabled)}
      strictQrOnly={Boolean(settings?.strict_qr_only)}
      initialShowOnboarding={!onboardingSeen}
      initialStats={initialStats}
      initialScans={initialScans}
    />
  );
}
