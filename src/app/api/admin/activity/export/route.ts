import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { requireAdminApi } from "@/lib/admin/auth";
import { getSuperAdminActivityLog } from "@/lib/admin/activity-log";

export async function GET() {
  const auth = await requireAdminApi({ superAdminOnly: true });
  if (!auth.ok) return auth.response;

  const rows = await getSuperAdminActivityLog(2000);

  const wb = new ExcelJS.Workbook();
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

  ws.getRow(1).font = { bold: true };

  for (const r of rows) {
    const atPkt = new Date(r.at).toLocaleString("en-PK", {
      timeZone: "Asia/Karachi",
    });
    ws.addRow({
      id: r.id,
      atPkt,
      category: r.category.toUpperCase(),
      action: r.action,
      actorName: r.actorName,
      actorRole: r.actorRole,
      summary: r.summary,
      details: r.details,
    });
  }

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
