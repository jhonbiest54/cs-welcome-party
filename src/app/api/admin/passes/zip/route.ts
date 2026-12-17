import { NextResponse, type NextRequest } from "next/server";
import JSZip from "jszip";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  getSharedPassRenderContext,
  issueOrRegeneratePassForRegistration,
  type SharedPassRenderContext,
} from "@/lib/pass/renderer";
import {
  createDownloadBatchToken,
  getDownloadedPassIdsState,
} from "@/lib/admin/pass-print-state";
import type { Database } from "@/types/database";

type RegistrationRow = Database["public"]["Tables"]["registrations"]["Row"];

export const maxDuration = 300;

const uuidSchema = z.string().uuid();
const PASS_4K_MIN_WIDTH = 3200;

function isPngBelow4K(buf: Buffer): boolean {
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

  try {
    const { searchParams } = new URL(request.url);
    const crIdRaw = searchParams.get("crId");
    const registrationIdRaw = searchParams.get("registrationId");
    const isBlobMode = searchParams.get("mode") === "blob";
    const isUrlMode = searchParams.get("mode") === "url";
    const forceFresh = searchParams.get("fresh") === "1";
    const forceRegen = searchParams.get("forceRegen") === "1";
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
      .select("*")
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
      query.returns<RegistrationRow[]>(),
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
        .select("registration_id, pass_hash, card_path, card_version, revoked")
        .in(
          "registration_id",
          regs.map((r) => r.id)
        ),
      admin.from("event_settings").select("card_version").eq("id", 1).maybeSingle(),
    ]);

    const targetVersion = settings?.card_version ?? 1;
    const passMap = new Map((passRows ?? []).map((p) => [p.registration_id, p]));

    let sharedCtxPromise: Promise<SharedPassRenderContext> | null = null;
    const getSharedCtx = () => {
      if (!sharedCtxPromise) {
        sharedCtxPromise = getSharedPassRenderContext();
      }
      return sharedCtxPromise;
    };

    // Single-student 4K PNG download (no redundant re-download after render)
    if (registrationId) {
      const reg = regs[0];
      const existing = passMap.get(reg.id);
      if (existing?.revoked) {
        return NextResponse.json(
          { error: "This pass has been revoked." },
          { status: 403 }
        );
      }

      const isStale = !existing || (existing.card_version ?? 0) < targetVersion;
      const filename = `${safeFileSegment(reg.full_name)}-${reg.reg_id}.png`;

      if (isUrlMode) {
        let readyCardPath: string | null = null;
        if (existing?.card_path && !forceFresh && !forceRegen && !isStale) {
          const { data: blob, error: dlErr } = await admin.storage
            .from("cards")
            .download(existing.card_path);
          if (!dlErr && blob) {
            const downloaded = Buffer.from(await blob.arrayBuffer());
            if (!isPngBelow4K(downloaded)) {
              readyCardPath = existing.card_path;
            }
          }
        }
        if (!readyCardPath) {
          const issued = await issueOrRegeneratePassForRegistration({
            registrationId: reg.id,
            adminUserId: auth.userId,
            rotateSalt: false,
            preloaded: await getSharedCtx(),
            prefetchedReg: reg,
            prefetchedPass: existing
              ? { pass_hash: existing.pass_hash, card_version: existing.card_version }
              : null,
          });
          readyCardPath = issued.cardPath;
        }
        let signedRes = await admin.storage
          .from("cards")
          .createSignedUrl(readyCardPath, 600);
        if (signedRes.error || !signedRes.data?.signedUrl) {
          await new Promise((resolve) => setTimeout(resolve, 300));
          signedRes = await admin.storage
            .from("cards")
            .createSignedUrl(readyCardPath, 600);
        }
        if (signedRes.error || !signedRes.data?.signedUrl) {
          return NextResponse.json(
            {
              error: `Failed to create signed URL for pass: ${signedRes.error?.message ?? "unknown storage error"}`,
            },
            { status: 500 }
          );
        }
        return NextResponse.json(
          {
            ok: true,
            signedUrl: signedRes.data.signedUrl,
            filename,
            cardPath: readyCardPath,
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }

      let bytes: Buffer | null = null;

      if (existing?.card_path && !forceFresh && !isStale) {
        const { data: blob, error: dlErr } = await admin.storage
          .from("cards")
          .download(existing.card_path);
        if (!dlErr && blob) {
          const downloaded = Buffer.from(await blob.arrayBuffer());
          if (!isPngBelow4K(downloaded)) {
            bytes = downloaded;
          }
        }
      }

      if (!bytes) {
        const issued = await issueOrRegeneratePassForRegistration({
          registrationId: reg.id,
          adminUserId: auth.userId,
          rotateSalt: false,
          preloaded: await getSharedCtx(),
          prefetchedReg: reg,
          prefetchedPass: existing
            ? { pass_hash: existing.pass_hash, card_version: existing.card_version }
            : null,
        });
        bytes = issued.pngBuffer;
      }

      return new NextResponse(bytes as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "X-Pass-Resolution": "3200x4800",
          "Cache-Control": "no-store",
        },
      });
    }

    // Batch ZIP export: parallel fetch + single shared context + direct pngBuffer reuse (never re-download!)
    const zip = new JSZip();
    const usedNames = new Set<string>();
    const exportedIds: string[] = [];
    const maxInline4kUpgrades = crId ? regs.length : 25;
    let inline4kUpgrades = 0;
    let failedCount = 0;

    const BATCH_CONCURRENCY = 8;
    for (let i = 0; i < regs.length; i += BATCH_CONCURRENCY) {
      const chunk = regs.slice(i, i + BATCH_CONCURRENCY);
      const results = await Promise.all(
        chunk.map(async (reg) => {
          try {
            const existing = passMap.get(reg.id);
            if (existing?.revoked) return null;

            const isStale = !existing || (existing.card_version ?? 0) < targetVersion;
            const shouldRegenNow = !existing?.card_path || forceFresh || isStale;
            let bytes: Buffer | null = null;

            if (shouldRegenNow) {
              if (!isStale || inline4kUpgrades < maxInline4kUpgrades) {
                if (isStale) inline4kUpgrades++;
                const issued = await issueOrRegeneratePassForRegistration({
                  registrationId: reg.id,
                  adminUserId: auth.userId,
                  rotateSalt: false,
                  preloaded: await getSharedCtx(),
                  prefetchedReg: reg,
                  prefetchedPass: existing
                    ? { pass_hash: existing.pass_hash, card_version: existing.card_version }
                    : null,
                });
                bytes = issued.pngBuffer;
              } else if (existing?.card_path) {
                const { data: fallbackBlob } = await admin.storage
                  .from("cards")
                  .download(existing.card_path);
                if (fallbackBlob) {
                  bytes = Buffer.from(await fallbackBlob.arrayBuffer());
                }
              }
            } else if (existing?.card_path) {
              const { data: initialBlob } = await admin.storage
                .from("cards")
                .download(existing.card_path);
              const candidate = initialBlob
                ? Buffer.from(await initialBlob.arrayBuffer())
                : null;

              if (candidate && !isPngBelow4K(candidate)) {
                bytes = candidate;
              } else if (inline4kUpgrades < maxInline4kUpgrades) {
                inline4kUpgrades++;
                const issued = await issueOrRegeneratePassForRegistration({
                  registrationId: reg.id,
                  adminUserId: auth.userId,
                  rotateSalt: false,
                  preloaded: await getSharedCtx(),
                  prefetchedReg: reg,
                  prefetchedPass: {
                    pass_hash: existing.pass_hash,
                    card_version: existing.card_version,
                  },
                });
                bytes = issued.pngBuffer;
              } else {
                bytes = candidate;
              }
            }

            if (!bytes) {
              failedCount++;
              return null;
            }
            return { reg, bytes };
          } catch {
            failedCount++;
            return null;
          }
        })
      );

      for (const item of results) {
        if (!item) continue;
        const { reg, bytes } = item;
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
      }
    }

    if (exportedIds.length === 0) {
      return NextResponse.json(
        {
          error:
            "Could not prepare pass images for this batch. Please try smaller section batches or Individual download.",
        },
        { status: 500 }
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

    const printBatchId = await createDownloadBatchToken({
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
        failedCount,
        onlyNew,
        batchId: printBatchId,
        scope: crId ? "cr_section" : "all",
      },
    });

    const finalFilename = `${zipLabel}.zip`;
    const commonHeaders: Record<string, string> = {
      ...(printBatchId ? { "X-Print-Batch-Id": printBatchId } : {}),
      "X-Exported-Count": String(exportedIds.length),
      "X-Failed-Count": String(failedCount),
      "Cache-Control": "no-store",
    };

    return new NextResponse(zipBuffer as unknown as BodyInit, {
      status: 200,
      headers: isBlobMode
        ? {
            "Content-Type": "application/octet-stream",
            "X-File-Name": finalFilename,
            ...commonHeaders,
          }
        : {
            "Content-Type": "application/zip",
            "Content-Disposition": `attachment; filename="${finalFilename}"`,
            ...commonHeaders,
          },
    });
  } catch (err) {
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Unexpected server error generating passes ZIP.";
    return NextResponse.json(
      { error: `ZIP export failed: ${message}` },
      { status: 500 }
    );
  }
}
