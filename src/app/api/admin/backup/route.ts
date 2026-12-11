import { NextResponse, type NextRequest } from "next/server";
import JSZip from "jszip";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { generateAdminWorkbookBuffer } from "@/lib/admin/export-workbook";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi({ superAdminOnly: true });
  if (!auth.ok) return auth.response;

  const saveToCloud = request.nextUrl.searchParams.get("saveToCloud") === "1";
  const admin = createSupabaseAdminClient();

  const [
    { data: eventSettings },
    { data: paymentAccounts },
    { data: staffAllowlist },
    { data: staffProfiles },
    { data: registrations },
    { data: cashHandovers },
    { data: crTransfers },
    { data: passes },
    { data: scanLogs },
    { data: auditLog },
    { data: announcements },
    { data: announcementAcks },
    { data: partyExpenses },
    xlsxBuffer,
  ] = await Promise.all([
    admin.from("event_settings").select("*"),
    admin.from("payment_accounts").select("*").order("sort_order", { ascending: true }),
    admin.from("staff_allowlist").select("*"),
    admin.from("staff_profiles").select("*"),
    admin.from("registrations").select("*").order("created_at", { ascending: true }),
    admin.from("cash_handovers").select("*").order("handed_over_at", { ascending: false }),
    admin.from("cr_transfers").select("*").order("created_at", { ascending: false }),
    admin.from("passes").select("*"),
    admin.from("scan_logs").select("*").order("scanned_at", { ascending: false }).limit(5000),
    admin.from("audit_log").select("*").order("at", { ascending: false }).limit(5000),
    admin.from("announcements").select("*").order("created_at", { ascending: false }),
    admin.from("announcement_acks").select("*"),
    admin.from("party_expenses").select("*").order("incurred_at", { ascending: false }),
    generateAdminWorkbookBuffer({
      role: "super_admin",
      actorName: auth.profile.full_name,
    }),
  ]);

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dateTag = new Date().toISOString().slice(0, 10);

  const jsonPayload = JSON.stringify(
    {
      exportedAtIso: new Date().toISOString(),
      exportedBy: auth.profile.full_name,
      tables: {
        event_settings: eventSettings ?? [],
        payment_accounts: paymentAccounts ?? [],
        staff_allowlist: staffAllowlist ?? [],
        staff_profiles: staffProfiles ?? [],
        registrations: registrations ?? [],
        cash_handovers: cashHandovers ?? [],
        cr_transfers: crTransfers ?? [],
        passes: passes ?? [],
        scan_logs: scanLogs ?? [],
        audit_log: auditLog ?? [],
        announcements: announcements ?? [],
        announcement_acks: announcementAcks ?? [],
        party_expenses: partyExpenses ?? [],
      },
    },
    null,
    2
  );

  const zip = new JSZip();
  zip.file(`awkum-backup-${dateTag}.json`, jsonPayload);
  zip.file(`awkum-cs-party-${dateTag}.xlsx`, xlsxBuffer);

  const zipBuffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 5 },
  });

  if (saveToCloud) {
    try {
      await admin.storage.createBucket("backups", { public: false });
    } catch {
      // Bucket already exists
    }
    await admin.storage
      .from("backups")
      .upload(`manual/awkum-full-backup-${stamp}.zip`, zipBuffer, {
        contentType: "application/zip",
        upsert: true,
      });
  }

  await writeAuditLog({
    staffId: auth.userId,
    action: "FULL_BACKUP_DOWNLOADED",
    meta: {
      saveToCloud,
      registrationsCount: (registrations ?? []).length,
      passesCount: (passes ?? []).length,
      expensesCount: (partyExpenses ?? []).length,
    },
  });

  if (saveToCloud && request.nextUrl.searchParams.get("mode") === "json") {
    return NextResponse.json({
      ok: true,
      path: `manual/awkum-full-backup-${stamp}.zip`,
      savedAt: new Date().toISOString(),
    });
  }

  return new NextResponse(new Uint8Array(zipBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="awkum-full-backup-${dateTag}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
