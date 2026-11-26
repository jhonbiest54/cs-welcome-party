import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  AdminScansClient,
  type ScanLogViewItem,
} from "@/components/admin/AdminScansClient";

export const dynamic = "force-dynamic";

export default async function AdminScansPage() {
  const admin = createSupabaseAdminClient();

  const [
    { data: logs },
    { data: regs },
    { data: staff },
    { count: checkedInCount },
    { count: approvedCount },
  ] = await Promise.all([
    admin
      .from("scan_logs")
      .select("*")
      .order("scanned_at", { ascending: false })
      .limit(80),
    admin.from("registrations").select("id, reg_id, full_name"),
    admin.from("staff_profiles").select("user_id, full_name"),
    admin
      .from("passes")
      .select("*", { count: "exact", head: true })
      .eq("checked_in", true),
    admin
      .from("registrations")
      .select("*", { count: "exact", head: true })
      .eq("status", "approved"),
  ]);

  const regMap = new Map((regs ?? []).map((r) => [r.id, r]));
  const staffMap = new Map((staff ?? []).map((s) => [s.user_id, s.full_name]));

  const items: ScanLogViewItem[] = (logs ?? []).map((l) => {
    const reg = l.registration_id ? regMap.get(l.registration_id) : undefined;
    return {
      id: l.id,
      scanned_at: l.scanned_at,
      synced_at: l.synced_at,
      scan_mode: l.scan_mode,
      status: l.status,
      identifier: l.identifier,
      details: l.details,
      reg_id: reg?.reg_id ?? null,
      student_name: reg?.full_name ?? null,
      staff_name: l.staff_id ? staffMap.get(l.staff_id) ?? null : null,
    };
  });

  return (
    <AdminScansClient
      initialScans={items}
      checkedInCount={checkedInCount ?? 0}
      approvedCount={approvedCount ?? 0}
    />
  );
}
