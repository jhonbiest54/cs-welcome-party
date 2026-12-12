import { NextResponse, type NextRequest } from "next/server";
import JSZip from "jszip";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { issueOrRegeneratePassForRegistration } from "@/lib/pass/renderer";

export const maxDuration = 60;

const uuidSchema = z.string().uuid();

function safeFileSegment(name: string): string {
  return (
    name
      .trim()
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Student"
  );
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const crIdRaw = searchParams.get("crId");
  const registrationIdRaw = searchParams.get("registrationId");
  const isBlobMode = searchParams.get("mode") === "blob";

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

  const { data: passRows } = await admin
    .from("passes")
    .select("registration_id, card_path, card_version, revoked")
    .in(
      "registration_id",
      regs.map((r) => r.id)
    );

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
    const forceFresh = searchParams.get("fresh") === "1";
    if (!cardPath || forceFresh) {
      const issued = await issueOrRegeneratePassForRegistration({
        registrationId: reg.id,
        adminUserId: auth.userId,
        rotateSalt: false,
      });
      cardPath = issued.cardPath;
    }

    let { data: blob, error: dlErr } = await admin.storage
      .from("cards")
      .download(cardPath);

    if ((dlErr || !blob) && existing?.card_path) {
      const issued = await issueOrRegeneratePassForRegistration({
        registrationId: reg.id,
        adminUserId: auth.userId,
        rotateSalt: false,
      });
      const retry = await admin.storage.from("cards").download(issued.cardPath);
      blob = retry.data;
      dlErr = retry.error;
    }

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

  // Batch ZIP export (stream existing cards fast; only generate missing ones)
  const zip = new JSZip();
  const usedNames = new Set<string>();
  const forceFresh = searchParams.get("fresh") === "1";

  for (let i = 0; i < regs.length; i += 15) {
    const chunk = regs.slice(i, i + 15);
    await Promise.all(
      chunk.map(async (reg) => {
        const existing = passMap.get(reg.id);
        if (existing?.revoked) return;

        let cardPath = existing?.card_path ?? null;
        if (!cardPath || forceFresh) {
          const issued = await issueOrRegeneratePassForRegistration({
            registrationId: reg.id,
            adminUserId: auth.userId,
            rotateSalt: false,
          });
          cardPath = issued.cardPath;
        }

        let { data: blob } = await admin.storage
          .from("cards")
          .download(cardPath);
        if (!blob && existing?.card_path) {
          const issued = await issueOrRegeneratePassForRegistration({
            registrationId: reg.id,
            adminUserId: auth.userId,
            rotateSalt: false,
          });
          const retry = await admin.storage.from("cards").download(issued.cardPath);
          blob = retry.data;
        }
        if (!blob) return;

        const base = `${safeFileSegment(reg.full_name)} - ${reg.reg_id}`;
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
    compression: "STORE",
  });

  let zipLabel = "AWKUM CS 2026 - All Passes";
  if (crId) {
    const { data: crProf } = await admin
      .from("staff_profiles")
      .select("full_name, assigned_program, assigned_semester, assigned_section")
      .eq("user_id", crId)
      .maybeSingle();
    if (crProf?.full_name) {
      const prog = crProf.assigned_program
        ? crProf.assigned_program.toUpperCase()
        : "";
      const sem = crProf.assigned_semester
        ? `Semester ${crProf.assigned_semester}`
        : "";
      const sec = crProf.assigned_section
        ? `Section ${crProf.assigned_section.toUpperCase()}`
        : "";
      const classPart = [prog, sem, sec].filter(Boolean).join(" ");
      zipLabel = classPart
        ? `${safeFileSegment(crProf.full_name)} - ${safeFileSegment(classPart)}`
        : `${safeFileSegment(crProf.full_name)} - Passes`;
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

  const finalFilename = `${zipLabel}.zip`;
  return new NextResponse(new Uint8Array(zipBuffer), {
    status: 200,
    headers: isBlobMode
      ? {
          "Content-Type": "application/octet-stream",
          "X-File-Name": finalFilename,
          "Cache-Control": "no-store",
        }
      : {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="${finalFilename}"`,
          "Cache-Control": "no-store",
        },
  });
}
