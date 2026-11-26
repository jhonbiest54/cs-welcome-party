import { NextResponse, type NextRequest } from "next/server";
import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { generateAdminWorkbookBuffer } from "@/lib/admin/export-workbook";

function isAuthorizedCron(request: NextRequest): boolean {
  const { CRON_SECRET } = getServerEnv();
  const authHeader = request.headers.get("authorization");
  return authHeader === `Bearer ${CRON_SECRET}`;
}

export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const buffer = await generateAdminWorkbookBuffer();
  const admin = createSupabaseAdminClient();
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filePath = `daily/awkum-backup-${stamp}.xlsx`;

  const { error: uploadErr } = await admin.storage
    .from("backups")
    .upload(filePath, buffer, {
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      upsert: false,
    });

  if (uploadErr) {
    return NextResponse.json(
      { error: `Backup upload failed: ${uploadErr.message}` },
      { status: 500 }
    );
  }

  // Retain latest 14 backups in daily/
  const { data: listed } = await admin.storage.from("backups").list("daily", {
    limit: 100,
    sortBy: { column: "created_at", order: "desc" },
  });

  let pruned = 0;
  if (listed && listed.length > 14) {
    const toRemove = listed.slice(14).map((item) => `daily/${item.name}`);
    await admin.storage.from("backups").remove(toRemove);
    pruned = toRemove.length;
  }

  return NextResponse.json({
    ok: true,
    filePath,
    bytes: buffer.byteLength,
    pruned,
  });
}
