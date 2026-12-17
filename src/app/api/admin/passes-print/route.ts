import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  confirmDownloadBatchToken,
  getDownloadedPassIdsState,
  markPassIdsDownloaded,
  unmarkPassIdsDownloaded,
} from "@/lib/admin/pass-print-state";

export const dynamic = "force-dynamic";

const postSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("confirm_batch"),
    batchId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("mark_downloaded"),
    registrationIds: z.array(z.string().uuid()).min(1).max(2000),
    recordZipLog: z.boolean().optional(),
    crStaffId: z.string().uuid().nullable().optional(),
    onlyNew: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("unmark_downloaded"),
    registrationIds: z.array(z.string().uuid()).min(1).max(2000),
  }),
]);

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const crIdRaw = searchParams.get("crStaffId");
  const includeUrls = searchParams.get("includeUrls") === "1";
  const onlyNew =
    searchParams.get("only") === "new" ||
    searchParams.get("only") === "unprinted";
  const crStaffId = crIdRaw ? z.string().uuid().safeParse(crIdRaw).data : null;
  if (crIdRaw && !crStaffId) {
    return NextResponse.json(
      { error: "Invalid CR/GR staff ID." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  let regQuery = admin
    .from("registrations")
    .select(
      "id, reg_id, full_name, program, semester, section, collected_by_staff_id, created_at, verified_at"
    )
    .eq("status", "approved")
    .order("program", { ascending: true })
    .order("semester", { ascending: true })
    .order("section", { ascending: true })
    .order("full_name", { ascending: true });

  if (crStaffId) {
    regQuery = regQuery.eq("collected_by_staff_id", crStaffId);
  }

  const [
    { data: regs, error: regErr },
    { data: staffRows },
    downloadState,
    { data: settings },
  ] = await Promise.all([
    regQuery,
    admin
      .from("staff_profiles")
      .select("user_id, full_name, role")
      .in("role", ["cr", "gr"]),
    getDownloadedPassIdsState(),
    includeUrls
      ? admin.from("event_settings").select("card_version").eq("id", 1).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  if (regErr) {
    return NextResponse.json(
      { error: "Failed to load approved passes." },
      { status: 500 }
    );
  }

  const allRegs = regs ?? [];
  const regIds = allRegs.map((r) => r.id);
  const targetVersion = settings?.card_version ?? 1;
  const revokedIds = new Set<string>();
  const readyCardPathByRegId = new Map<string, string>();
  if (regIds.length > 0) {
    const { data: passRows } = await admin
      .from("passes")
      .select("registration_id, card_path, card_version, revoked")
      .in("registration_id", regIds);
    for (const p of passRows ?? []) {
      if (p.revoked) {
        revokedIds.add(p.registration_id);
      } else if (
        includeUrls &&
        p.card_path &&
        (p.card_version ?? 0) >= targetVersion
      ) {
        readyCardPathByRegId.set(p.registration_id, p.card_path);
      }
    }
  }

  const staffNameMap = new Map(
    (staffRows ?? []).map((s) => [
      s.user_id,
      `${s.full_name} (${s.role.toUpperCase()})`,
    ])
  );

  let students = allRegs
    .filter((r) => !revokedIds.has(r.id))
    .map((r) => ({
      id: r.id,
      regId: r.reg_id,
      fullName: r.full_name,
      program: r.program,
      semester: r.semester,
      section: r.section,
      crStaffId: r.collected_by_staff_id,
      crName: r.collected_by_staff_id
        ? staffNameMap.get(r.collected_by_staff_id) ?? "CR/GR"
        : "Direct Online",
      approvedAt: r.verified_at ?? r.created_at,
      downloaded: downloadState.downloadedSet.has(r.id),
      readyUrl: null as string | null,
    }));

  const downloadedCount = students.filter((s) => s.downloaded).length;
  const newCount = students.length - downloadedCount;

  if (onlyNew) {
    students = students.filter((s) => !s.downloaded);
  }

  if (includeUrls && students.length > 0) {
    const pathsToSign = Array.from(
      new Set(
        students
          .map((s) => readyCardPathByRegId.get(s.id))
          .filter((p): p is string => Boolean(p))
      )
    );
    const urlByPath = new Map<string, string>();
    for (let i = 0; i < pathsToSign.length; i += 200) {
      const chunk = pathsToSign.slice(i, i + 200);
      const { data: signedList } = await admin.storage
        .from("cards")
        .createSignedUrls(chunk, 600);
      for (const item of signedList ?? []) {
        if (item.path && item.signedUrl) {
          urlByPath.set(item.path, item.signedUrl);
        }
      }
    }
    students = students.map((s) => {
      const path = readyCardPathByRegId.get(s.id);
      return {
        ...s,
        readyUrl: path ? (urlByPath.get(path) ?? null) : null,
      };
    });
  }

  return NextResponse.json(
    {
      ok: true,
      totalCount: downloadedCount + newCount,
      downloadedCount,
      newCount,
      students,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid print state payload." },
      { status: 400 }
    );
  }

  const adminName = auth.profile.full_name;
  const data = parsed.data;

  if (data.action === "confirm_batch") {
    const res = await confirmDownloadBatchToken({
      batchId: data.batchId,
      staffId: auth.userId,
      adminName,
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: "Download batch token not found." },
        { status: 404 }
      );
    }
    return NextResponse.json({
      ok: true,
      addedCount: res.addedCount,
      downloadedIds: res.downloadedIds,
      updatedAt: res.updatedAt,
    });
  }

  if (data.action === "mark_downloaded") {
    const saved = await markPassIdsDownloaded({
      idsToAdd: data.registrationIds,
      staffId: auth.userId,
      adminName,
    });
    await writeAuditLog({
      staffId: auth.userId,
      action: "PASSES_MARKED_DOWNLOADED",
      meta: { count: data.registrationIds.length },
    });
    if (data.recordZipLog) {
      await writeAuditLog({
        staffId: auth.userId,
        action: "PASSES_ZIP_DOWNLOADED",
        targetId: data.crStaffId ?? null,
        meta: {
          crId: data.crStaffId ?? null,
          count: data.registrationIds.length,
          onlyNew: Boolean(data.onlyNew),
          scope: data.crStaffId ? "cr_section" : "all",
        },
      });
    }
    return NextResponse.json({
      ok: true,
      downloadedIds: saved.downloadedIds,
      updatedAt: saved.updatedAt,
    });
  }

  const saved = await unmarkPassIdsDownloaded({
    idsToRemove: data.registrationIds,
    staffId: auth.userId,
    adminName,
  });
  await writeAuditLog({
    staffId: auth.userId,
    action: "PASSES_UNMARKED_DOWNLOADED",
    meta: { count: data.registrationIds.length },
  });
  return NextResponse.json({
    ok: true,
    downloadedIds: saved.downloadedIds,
    updatedAt: saved.updatedAt,
  });
}
