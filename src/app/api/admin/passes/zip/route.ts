import { NextResponse, type NextRequest } from "next/server";
import JSZip from "jszip";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { issueOrRegeneratePassForRegistration } from "@/lib/pass/renderer";

const uuidSchema = z.string().uuid();

function safeFileSegment(name: string): string {
  return name.trim().replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "Student";
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const crIdRaw = searchParams.get("crId");
  const registrationIdRaw = searchParams.get("registrationId");

  const crId = crIdRaw ? uuidSchema.safeParse(crIdRaw).data : null;
  const registrationId = registrationIdRaw
    ? uuidSchema.safeParse(registrationIdRaw).data
    : null;

  if ((crIdRaw && !crId) || (registrationIdRaw && !registrationId)) {
    return NextResponse.json(
      { error: "Invalid identifier parameter." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();

  let query = admin
    .from("registrations")
    .select("id, reg_id, full_name, status, collected_by_staff_id")
    .eq("status", "approved")
    .order("full_name", { ascending: true });

  if (registrationId) {
    query = query.eq("id", registrationId);
  } else if (crId) {
    query = query.eq("collected_by_staff_id", crId);
  }

  const { data: regs, error: regErr } = await query;
  if (regErr || !regs || regs.length === 0) {
    return NextResponse.json(
      { error: "No approved students found to export." },
      { status: 404 }
    );
  }

  const [{ data: settingsRow }, { data: passRows }] = await Promise.all([
    admin.from("event_settings").select("card_version").eq("id", 1).single(),
    admin
      .from("passes")
      .select("registration_id, card_path, card_version, revoked")
      .in(
        "registration_id",
        regs.map((r) => r.id)
      ),
  ]);

  const targetCardVersion = settingsRow?.card_version ?? 1;
  const passMap = new Map((passRows ?? []).map((p) => [p.registration_id, p]));

  // Single-student PNG download
  if (registrationId) {
    const reg = regs[0];
    const existing = passMap.get(reg.id);
    if (existing?.revoked) {
      return NextResponse.json(
        { error: "This pass has been revoked." },
        { status: 403 }
      );
    }

    let cardPath = existing?.card_path ?? null;
    const isStale = (existing?.card_version ?? 0) < targetCardVersion;
    if (!cardPath || isStale) {
      const issued = await issueOrRegeneratePassForRegistration({
        registrationId: reg.id,
        adminUserId: auth.userId,
        rotateSalt: false,
      });
      cardPath = issued.cardPath;
    }

    const { data: blob, error: dlErr } = await admin.storage
      .from("cards")
      .download(cardPath);

    if (dlErr || !blob) {
      return NextResponse.json(
        { error: "Failed to download pass card." },
        { status: 500 }
      );
    }

    const bytes = Buffer.from(await blob.arrayBuffer());
    const filename = `${safeFileSegment(reg.full_name)}-${reg.reg_id}.png`;
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // Batch ZIP export
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (let i = 0; i < regs.length; i += 5) {
    const chunk = regs.slice(i, i + 5);
    await Promise.all(
      chunk.map(async (reg) => {
        const existing = passMap.get(reg.id);
        if (existing?.revoked) return;

        let cardPath = existing?.card_path ?? null;
        const isStale = (existing?.card_version ?? 0) < targetCardVersion;
        if (!cardPath || isStale) {
          const issued = await issueOrRegeneratePassForRegistration({
            registrationId: reg.id,
            adminUserId: auth.userId,
            rotateSalt: false,
          });
          cardPath = issued.cardPath;
        }

        const { data: blob } = await admin.storage
          .from("cards")
          .download(cardPath);
        if (!blob) return;

        const base = `${safeFileSegment(reg.full_name)}-${reg.reg_id}`;
        let fileName = `${base}.png`;
        let counter = 2;
        while (usedNames.has(fileName)) {
          fileName = `${base}_${counter++}.png`;
        }
        usedNames.add(fileName);

        zip.file(fileName, Buffer.from(await blob.arrayBuffer()));
      })
    );
  }

  const zipBuffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  let zipLabel = "AWKUM-CS-2026-Passes";
  if (crId) {
    const { data: crProf } = await admin
      .from("staff_profiles")
      .select("full_name")
      .eq("user_id", crId)
      .maybeSingle();
    if (crProf?.full_name) {
      zipLabel = `${safeFileSegment(crProf.full_name)}-Passes`;
    }
  }

  if (!registrationId && usedNames.size > 0) {
    await writeAuditLog({
      staffId: auth.userId,
      action: "PASSES_ZIP_DOWNLOADED",
      targetId: crId ?? null,
      meta: {
        crId: crId ?? null,
        count: usedNames.size,
        scope: crId ? "cr_section" : "all",
      },
    });
  }

  return new NextResponse(new Uint8Array(zipBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zipLabel}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}
