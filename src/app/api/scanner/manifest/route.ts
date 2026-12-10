import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireScannerApi } from "@/lib/scanner/auth";

export async function GET(request: NextRequest) {
  const auth = await requireScannerApi(request.headers.get("x-forwarded-for"));
  if (!auth.ok) return auth.response;

  const admin = createSupabaseAdminClient();
  const { data: rows, error } = await admin
    .from("passes")
    .select(
      "pass_hash, checked_in, checked_in_at, revoked, registrations!inner(reg_id, full_name, cnic, program, semester, section, status, photo_path)"
    )
    .eq("revoked", false)
    .eq("registrations.status", "approved");

  if (error) {
    return NextResponse.json(
      { error: "Failed to build offline scanner manifest." },
      { status: 500 }
    );
  }

  const items = (rows ?? []).map((row) => {
    const reg = Array.isArray(row.registrations)
      ? row.registrations[0]
      : row.registrations;
    const tokenSha256 = crypto
      .createHash("sha256")
      .update(row.pass_hash)
      .digest("hex");

    return {
      tokenSha256,
      regId: reg?.reg_id ?? "",
      name: reg?.full_name ?? "",
      cnic: reg?.cnic ? `****-*******-${reg.cnic.replace(/\D/g, "").slice(-4)}` : null,
      program: reg?.program ?? "",
      semester: reg?.semester ?? 1,
      section: reg?.section ?? "A",
      checkedIn: row.checked_in,
      checkedInAt: row.checked_in_at,
    };
  });

  return NextResponse.json(
    {
      ok: true,
      generatedAt: new Date().toISOString(),
      count: items.length,
      items,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
