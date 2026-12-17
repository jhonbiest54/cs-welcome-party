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
    .order("verified_at", { ascending: false, nullsFirst: false })
    .order("full_name", { ascending: true });

  if (crStaffId) {
    regQuery = regQuery.eq("collected_by_staff_id", crStaffId);
  }

  const [{ data: regs, error: regErr }, { data: staffRows }, downloadState] =
    await Promise.all([
      regQuery,
      admin
        .from("staff_profiles")
        .select("user_id, full_name, role")
        .in("role", ["cr", "gr"]),
      getDownloadedPassIdsState(),
    ]);

  if (regErr) {
    return NextResponse.json(
      { error: "Failed to load approved passes." },
      { status: 500 }
    );
  }

  const allRegs = regs ?? [];
  const regIds = allRegs.map((r) => r.id);
  const revokedIds = new Set<string>();
  if (regIds.length > 0) {
    const { data: passRows } = await admin
      .from("passes")
      .select("registration_id, revoked")
      .in("registration_id", regIds);
    for (const p of passRows ?? []) {
      if (p.revoked) revokedIds.add(p.registration_id);
    }
  }

  const staffNameMap = new Map(
    (staffRows ?? []).map((s) => [
      s.user_id,
      `${s.full_name} (${s.role.toUpperCase()})`,
    ])
  );

  const students = allRegs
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
    }));

  const downloadedCount = students.filter((s) => s.downloaded).length;
  const newCount = students.length - downloadedCount;

  return NextResponse.json(
    {
      ok: true,
      totalCount: students.length,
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
