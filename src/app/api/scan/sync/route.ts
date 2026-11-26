import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireScannerApi } from "@/lib/scanner/auth";

const syncSchema = z.object({
  scans: z
    .array(
      z.object({
        passHash: z.string().trim().regex(/^[a-f0-9]{64}$/),
        mode: z.enum(["CHECKIN", "INSPECT"]).default("CHECKIN"),
        clientScanId: z.string().trim().min(4).max(80),
        scannedAt: z.string().trim().min(10),
      })
    )
    .min(1)
    .max(50),
});

export async function POST(request: NextRequest) {
  const auth = await requireScannerApi(request.headers.get("x-forwarded-for"));
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = syncSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid sync batch payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const results: Array<{ clientScanId: string; result: string }> = [];

  for (const item of parsed.data.scans) {
    const { data: verdictRaw, error } = await admin.rpc("verify_pass", {
      p_hash: item.passHash,
      p_mode: item.mode,
      p_staff: auth.userId,
      p_client_scan_id: item.clientScanId,
      p_scanned_at: item.scannedAt,
    });

    if (error || !verdictRaw) {
      results.push({ clientScanId: item.clientScanId, result: "ERROR" });
    } else {
      const r = String(
        (verdictRaw as { result?: string }).result ?? "UNKNOWN"
      );
      results.push({ clientScanId: item.clientScanId, result: r });
    }
  }

  return NextResponse.json({
    ok: true,
    syncedCount: results.filter((r) => r.result !== "ERROR").length,
    results,
  });
}
