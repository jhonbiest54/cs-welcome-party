import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { requireAdminApi } from "@/lib/admin/auth";
import { getSuperAdminActivityLog } from "@/lib/admin/activity-log";
import { applyOrangeSheetTheme } from "@/lib/admin/excel-theme";
import { stripRoleFromName } from "@/lib/format/author";

function sanitizeCell(val: string | null | undefined): string {
  if (!val) return "";
  const str = String(val).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, " ");
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export async function GET() {
  const auth = await requireAdminApi({ superAdminOnly: true });
  if (!auth.ok) return auth.response;

  const rows = await getSuperAdminActivityLog(2000);

  const wb = new ExcelJS.Workbook();
  wb.creator = "AWKUM CS Party Portal";
  wb.created = new Date();

  const ws = wb.addWorksheet("Activity Log");

  ws.columns = [
    { header: "Log ID", key: "id", width: 10 },
    { header: "Timestamp (PKT)", key: "atPkt", width: 24 },
    { header: "Category", key: "category", width: 15 },
    { header: "Action", key: "action", width: 26 },
    { header: "Actor", key: "actorName", width: 24 },
    { header: "Role", key: "actorRole", width: 14 },
    { header: "Summary", key: "summary", width: 48 },
    { header: "Details", key: "details", width: 52 },
  ];

  for (const r of rows) {
    const atPkt = new Date(r.at).toLocaleString("en-PK", {
      timeZone: "Asia/Karachi",
    });
    ws.addRow({
      id: r.id,
      atPkt,
      category: sanitizeCell(r.category.toUpperCase()),
      action: sanitizeCell(r.action),
      actorName: sanitizeCell(stripRoleFromName(r.actorName, "System")),
      actorRole: sanitizeCell(
        r.actorRole === "SUPER_ADMIN" ? "ADMIN" : r.actorRole
      ),
      summary: sanitizeCell(r.summary),
      details: sanitizeCell(r.details),
    });
  }

  const generatedPkt = new Date().toLocaleString("en-PK", {
    timeZone: "Asia/Karachi",
  });
  applyOrangeSheetTheme(ws, {
    reportTitle: "AWKUM CS PARTY 2026 — ACTIVITY AUDIT LOG",
    subtitle: `Scope: Full Audit Log · ${rows.length} Events · Generated ${generatedPkt} PKT`,
    totalsRow: {
      labelCol: 1,
      label: "TOTAL EVENTS",
      formulas: {
        4: (a, b, c) => `COUNTA(${c}${a}:${c}${b})`,
      },
    },
  });

  const buffer = await wb.xlsx.writeBuffer();
  const stamp = new Date().toISOString().slice(0, 10);

  return new NextResponse(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="awkum-activity-log-${stamp}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
