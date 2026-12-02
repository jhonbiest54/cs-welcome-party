import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { stripRoleFromName } from "@/lib/format/author";
import {
  AdminScansClient,
  type ScanLogViewItem,
  type ScannerBreakdownItem,
} from "@/components/admin/AdminScansClient";

export const dynamic = "force-dynamic";

export default async function AdminScansPage() {
  const profile = await requireStaffPage(["admin", "super_admin"]);
  const isSuperAdmin = profile.role === "super_admin";
  const admin = createSupabaseAdminClient();

  const [
    { data: logs },
    { data: allLogsForCounts },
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
    admin.from("scan_logs").select("staff_id, status"),
    admin.from("registrations").select("id, reg_id, full_name"),
    admin.from("staff_profiles").select("user_id, full_name, email, role"),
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
  const staffMap = new Map(
    (staff ?? []).map((s) => [s.user_id, stripRoleFromName(s.full_name, "Staff")])
  );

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

  const breakdownMap = new Map<string, ScannerBreakdownItem>();
  for (const s of (staff ?? []).filter((x) => x.role === "scanner")) {
    breakdownMap.set(s.user_id, {
      staffId: s.user_id,
      staffName: stripRoleFromName(s.full_name, "Scanner"),
      email: isSuperAdmin ? s.email : "",
      valid: 0,
      duplicate: 0,
      rejected: 0,
      total: 0,
    });
  }
  for (const l of allLogsForCounts ?? []) {
    if (!l.staff_id) continue;
    const entry = breakdownMap.get(l.staff_id) ?? {
      staffId: l.staff_id,
      staffName: staffMap.get(l.staff_id) ?? "Unknown Scanner",
      email: "",
      valid: 0,
      duplicate: 0,
      rejected: 0,
      total: 0,
    };
    if (l.status === "VALID") entry.valid++;
    else if (l.status === "DUPLICATE") entry.duplicate++;
    else if (l.status === "INVALID" || l.status === "NOT_ALLOWED") entry.rejected++;
    entry.total++;
    breakdownMap.set(l.staff_id, entry);
  }

  return (
    <AdminScansClient
      initialScans={items}
      scannerBreakdown={Array.from(breakdownMap.values())}
      checkedInCount={checkedInCount ?? 0}
      approvedCount={approvedCount ?? 0}
    />
  );
}
