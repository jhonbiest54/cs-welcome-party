import { NextResponse, type NextRequest } from "next/server";
import JSZip from "jszip";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { issueOrRegeneratePassForRegistration } from "@/lib/pass/renderer";
import {
  createDownloadBatchToken,
  getDownloadedPassIdsState,
} from "@/lib/admin/pass-print-state";

export const maxDuration = 60;

const uuidSchema = z.string().uuid();

const PASS_4K_MIN_WIDTH = 3200;

function isPngBelow4K(buf: Buffer): boolean {
  // Check PNG header + IHDR width (bytes 16..19 big-endian)
  if (buf.length < 24) return true;
  const isPng =
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47;
  if (!isPng) return true;
  return buf.readUInt32BE(16) < PASS_4K_MIN_WIDTH;
}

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
  const onlyNew =
    searchParams.get("only") === "new" ||
    searchParams.get("only") === "unprinted";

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
    .select(
      "id, reg_id, full_name, program, semester, section, status, collected_by_staff_id"
    )
    .eq("status", "approved")
    .order("program", { ascending: true })
    .order("semester", { ascending: true })
    .order("section", { ascending: true })
    .order("full_name", { ascending: true });

  if (registrationId) {
    query = query.eq("id", registrationId);
  } else if (crId) {
    query = query.eq("collected_by_staff_id", crId);
  }

  const [{ data: rawRegs, error: regErr }, downloadState] = await Promise.all([
    query,
    !registrationId && onlyNew
      ? getDownloadedPassIdsState()
      : Promise.resolve(null),
  ]);

  if (regErr || !rawRegs || rawRegs.length === 0) {
    return NextResponse.json(
      { error: "No approved students found to export." },
      { status: 404 }
    );
  }

  const regs =
    !registrationId && onlyNew && downloadState
      ? rawRegs.filter((r) => !downloadState.downloadedSet.has(r.id))
      : rawRegs;

  if (regs.length === 0) {
    return NextResponse.json(
      { error: "All approved passes in this selection have already been downloaded." },
      { status: 404 }
    );
  }

  const [{ data: passRows }, { data: settings }] = await Promise.all([
    admin
      .from("passes")
      .select("registration_id, card_path, card_version, revoked")
      .in(
        "registration_id",
        regs.map((r) => r.id)
      ),
    admin.from("event_settings").select("card_version").eq("id", 1).maybeSingle(),
  ]);

  const targetVersion = settings?.card_version ?? 1;
  const passMap = new Map((passRows ?? []).map((p) => [p.registration_id, p]));

  // Single-student 4K PNG download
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
    const isStale = !existing || (existing.card_version ?? 0) < targetVersion;
    if (!cardPath || forceFresh || isStale) {
      const issued = await issueOrRegeneratePassForRegistration({
        registrationId: reg.id,
        adminUserId: auth.userId,
        rotateSalt: false,
      });
      cardPath = issued.cardPath;
    }

    const { data: blob, error: dlErrInitial } = await admin.storage
      .from("cards")
      .download(cardPath);

    let dlErr = dlErrInitial;

    let bytes =
      !dlErr && blob ? Buffer.from(await blob.arrayBuffer()) : null;

    if (!bytes || isPngBelow4K(bytes)) {
      const issued = await issueOrRegeneratePassForRegistration({
        registrationId: reg.id,
        adminUserId: auth.userId,
        rotateSalt: false,
      });
      const retry = await admin.storage.from("cards").download(issued.cardPath);
      if (!retry.error && retry.data) {
        bytes = Buffer.from(await retry.data.arrayBuffer());
        dlErr = null;
      } else {
        dlErr = retry.error;
      }
    }

    if (dlErr || !bytes) {
      return NextResponse.json(
        { error: "Failed to download pass card." },
        { status: 500 }
      );
    }

    const filename = `${safeFileSegment(reg.full_name)}-${reg.reg_id}.png`;
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Pass-Resolution": "3200x4800",
        "Cache-Control": "no-store",
      },
    });
  }

  // Batch ZIP export: ensure 4K 3200x4800 quality & latest version cleanly inside section ZIPs
  const zip = new JSZip();
  const usedNames = new Set<string>();
  const exportedIds: string[] = [];
  const forceFresh = searchParams.get("fresh") === "1";
  const maxInline4kUpgrades = crId ? regs.length : 16;
  let inline4kUpgrades = 0;

  for (let i = 0; i < regs.length; i += 5) {
    const chunk = regs.slice(i, i + 5);
    await Promise.all(
      chunk.map(async (reg) => {
        const existing = passMap.get(reg.id);
        if (existing?.revoked) return;

        let cardPath = existing?.card_path ?? null;
        const isStale = !existing || (existing.card_version ?? 0) < targetVersion;
        const shouldRegen = !cardPath || forceFresh || isStale;
        if (shouldRegen && (!isStale || inline4kUpgrades < maxInline4kUpgrades)) {
          if (isStale) inline4kUpgrades++;
          const issued = await issueOrRegeneratePassForRegistration({
            registrationId: reg.id,
            adminUserId: auth.userId,
            rotateSalt: false,
          });
          cardPath = issued.cardPath;
        }

        if (!cardPath) return;
        const { data: initialBlob } = await admin.storage
          .from("cards")
          .download(cardPath);
        let bytes = initialBlob
          ? Buffer.from(await initialBlob.arrayBuffer())
          : null;

        if (!bytes || (isPngBelow4K(bytes) && inline4kUpgrades < maxInline4kUpgrades)) {
          if (bytes && isPngBelow4K(bytes)) inline4kUpgrades++;
          const issued = await issueOrRegeneratePassForRegistration({
            registrationId: reg.id,
            adminUserId: auth.userId,
            rotateSalt: false,
          });
          const retry = await admin.storage.from("cards").download(issued.cardPath);
          if (retry.data) {
            bytes = Buffer.from(await retry.data.arrayBuffer());
          }
        }
        if (!bytes) return;

        const base = `${safeFileSegment(reg.full_name)} - ${reg.reg_id}`;
        const sectionFolder = crId
          ? ""
          : `${safeFileSegment(`${reg.program.toUpperCase()} Sem ${reg.semester} (${reg.section})`)}/`;
        let fileName = `${sectionFolder}${base}.png`;
        let counter = 2;
        while (usedNames.has(fileName)) {
          fileName = `${sectionFolder}${base}_${counter++}.png`;
        }
        usedNames.add(fileName);
        exportedIds.push(reg.id);

        zip.file(fileName, bytes);
      })
    );
  }

  const zipBuffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "STORE",
  });

  let zipLabel = onlyNew
    ? `AWKUM CS 2026 - New Passes (${exportedIds.length})`
    : "AWKUM CS 2026 - All Passes";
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
      const baseCrLabel = classPart
        ? `${safeFileSegment(crProf.full_name)} - ${safeFileSegment(classPart)}`
        : `${safeFileSegment(crProf.full_name)} - Passes`;
      zipLabel = onlyNew
        ? `${baseCrLabel} - New (${exportedIds.length})`
        : baseCrLabel;
    }
  }

  let printBatchId: string | null = null;
  if (!registrationId && exportedIds.length > 0) {
    printBatchId = await createDownloadBatchToken({
      registrationIds: exportedIds,
      staffId: auth.userId,
      scope: crId ? "cr_section" : "all",
      onlyNew,
      crId,
    });
    await writeAuditLog({
      staffId: auth.userId,
      action: "PASSES_ZIP_DOWNLOADED",
      targetId: crId ?? null,
      meta: {
        crId: crId ?? null,
        count: exportedIds.length,
        onlyNew,
        batchId: printBatchId,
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
          ...(printBatchId ? { "X-Print-Batch-Id": printBatchId } : {}),
          "X-Exported-Count": String(exportedIds.length),
          "Cache-Control": "no-store",
        }
      : {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="${finalFilename}"`,
          ...(printBatchId ? { "X-Print-Batch-Id": printBatchId } : {}),
          "X-Exported-Count": String(exportedIds.length),
          "Cache-Control": "no-store",
        },
  });
}
