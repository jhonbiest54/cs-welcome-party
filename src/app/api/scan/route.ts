import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireScannerApi } from "@/lib/scanner/auth";

const scanSchema = z.object({
  passHash: z.string().trim().optional(),
  regId: z.string().trim().optional(),
  mode: z.enum(["CHECKIN", "INSPECT"]).default("CHECKIN"),
  clientScanId: z.string().trim().max(80).optional(),
  scannedAt: z.string().trim().optional(),
});

export async function POST(request: NextRequest) {
  const auth = await requireScannerApi(request.headers.get("x-forwarded-for"));
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = scanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid scan payload." },
      { status: 400 }
    );
  }

  const { mode, clientScanId, scannedAt } = parsed.data;
  let targetHash = parsed.data.passHash?.trim().toLowerCase() ?? "";

  const admin = createSupabaseAdminClient();

  if (!targetHash && parsed.data.regId) {
    if (auth.strictQrOnly) {
      return NextResponse.json(
        { error: "Strict QR-only mode is enabled. Scan the pass QR code directly." },
        { status: 403 }
      );
    }

    const rawQuery = parsed.data.regId.trim();
    const digitsOnly = rawQuery.replace(/\D/g, "");
    let regIdLookup: string | null = null;

    if (digitsOnly.length === 13) {
      const formattedCnic = `${digitsOnly.slice(0, 5)}-${digitsOnly.slice(5, 12)}-${digitsOnly.slice(12)}`;
      const { data: approvedByCnic } = await admin
        .from("registrations")
        .select("id")
        .or(`cnic.eq.${formattedCnic},cnic.eq.${digitsOnly}`)
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const regByCnic = approvedByCnic
        ? approvedByCnic
        : (
            await admin
              .from("registrations")
              .select("id")
              .or(`cnic.eq.${formattedCnic},cnic.eq.${digitsOnly}`)
              .neq("status", "rejected")
              .order("created_at", { ascending: false })
              .limit(1)
              .maybeSingle()
          ).data;

      if (!regByCnic) {
        return NextResponse.json({
          ok: true,
          verdict: { result: "INVALID" },
        });
      }
      regIdLookup = regByCnic.id;
    } else {
      let cleanRegId = rawQuery.toUpperCase();
      if (/^\d{4,6}$/.test(cleanRegId)) {
        const { data: cfg } = await admin
          .from("event_settings")
          .select("id_prefix")
          .eq("id", 1)
          .maybeSingle();
        const prefix = cfg?.id_prefix || "AWKUM-CS-2026";
        cleanRegId = `${prefix}-${cleanRegId}`;
      }

      const { data: reg } = await admin
        .from("registrations")
        .select("id")
        .eq("reg_id", cleanRegId)
        .maybeSingle();

      if (!reg) {
        return NextResponse.json({
          ok: true,
          verdict: { result: "INVALID" },
        });
      }
      regIdLookup = reg.id;
    }

    const { data: passRow } = await admin
      .from("passes")
      .select("pass_hash")
      .eq("registration_id", regIdLookup)
      .maybeSingle();

    if (!passRow) {
      return NextResponse.json({
        ok: true,
        verdict: { result: "NOT_ALLOWED" },
      });
    }
    targetHash = passRow.pass_hash;
  }

  if (!/^[a-f0-9]{64}$/.test(targetHash)) {
    return NextResponse.json({
      ok: true,
      verdict: { result: "INVALID" },
    });
  }

  const scanId = clientScanId || crypto.randomUUID();
  const { data: verdictRaw, error: rpcErr } = await admin.rpc("verify_pass", {
    p_hash: targetHash,
    p_mode: mode,
    p_staff: auth.userId,
    p_client_scan_id: scanId,
    p_scanned_at: scannedAt ?? new Date().toISOString(),
  });

  if (rpcErr || !verdictRaw) {
    return NextResponse.json(
      { error: "Verification failed at gate database." },
      { status: 500 }
    );
  }

  const verdict = verdictRaw as Record<string, unknown>;
  let photoUrl: string | null = null;
  if (typeof verdict.photo_path === "string" && verdict.photo_path) {
    const { data: signed } = await admin.storage
      .from("photos")
      .createSignedUrl(verdict.photo_path, 300);
    photoUrl = signed?.signedUrl ?? null;
  }

  return NextResponse.json({
    ok: true,
    verdict: {
      ...verdict,
      photoUrl,
    },
  });
}
