import { NextResponse } from "next/server";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { generateAdminWorkbookBuffer } from "@/lib/admin/export-workbook";

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const role = auth.profile.role === "super_admin" ? "super_admin" : "admin";
  const buffer = await generateAdminWorkbookBuffer({
    role,
    actorName: auth.profile.full_name,
  });
  await writeAuditLog({
    staffId: auth.userId,
    action: "EXPORT_EXCEL",
    meta: { bytes: buffer.byteLength, scope: role },
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="awkum-cs-party-${dateTag}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
