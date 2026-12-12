import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const passesHandoverSchema = z.object({
  crStaffId: z.string().uuid(),
  handedOver: z.boolean(),
  registrationIds: z.array(z.string().uuid()).optional(),
  notes: z.string().max(300).optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const parsedCrId = z.string().uuid().safeParse(searchParams.get("crStaffId"));
  if (!parsedCrId.success) {
    return NextResponse.json(
      { error: "Invalid CR/GR staff ID." },
      { status: 400 }
    );
  }

  const crStaffId = parsedCrId.data;
  const admin = createSupabaseAdminClient();

  const [{ data: regs, error: regErr }, { data: latestLog }] = await Promise.all([
    admin
      .from("registrations")
      .select("id, reg_id, full_name, program, semester, section")
      .eq("collected_by_staff_id", crStaffId)
      .eq("status", "approved")
      .order("full_name", { ascending: true }),
    admin
      .from("audit_log")
      .select("action, meta")
      .eq("target_id", crStaffId)
      .in("action", ["CR_PASSES_HANDED_OVER", "CR_PASSES_HANDOVER_UNDONE"])
      .order("at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (regErr) {
    return NextResponse.json(
      { error: "Failed to load approved students." },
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

  const activeStudents = allRegs
    .filter((r) => !revokedIds.has(r.id))
    .map((r) => ({
      id: r.id,
      regId: r.reg_id,
      fullName: r.full_name,
      program: r.program,
      semester: r.semester,
      section: r.section,
    }));

  let handedOverRegistrationIds: string[] = [];
  if (latestLog?.action === "CR_PASSES_HANDED_OVER") {
    const meta = (latestLog.meta ?? {}) as Record<string, unknown>;
    if (Array.isArray(meta.registrationIds)) {
      const validSet = new Set(activeStudents.map((s) => s.id));
      handedOverRegistrationIds = meta.registrationIds.filter(
        (id): id is string => typeof id === "string" && validSet.has(id)
      );
    } else if (typeof meta.passCount === "number" && meta.passCount > 0) {
      handedOverRegistrationIds = activeStudents.map((s) => s.id);
    }
  }

  return NextResponse.json({
    ok: true,
    crStaffId,
    students: activeStudents,
    handedOverRegistrationIds,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = passesHandoverSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 }
    );
  }

  const { crStaffId, handedOver, registrationIds, notes } = parsed.data;
  const admin = createSupabaseAdminClient();

  const { data: crProfile, error: crErr } = await admin
    .from("staff_profiles")
    .select("user_id, full_name, role")
    .eq("user_id", crStaffId)
    .in("role", ["cr", "gr"])
    .maybeSingle();

  if (crErr || !crProfile) {
    return NextResponse.json(
      { error: "CR/GR account not found." },
      { status: 404 }
    );
  }

  const { data: approvedRegs, error: regErr } = await admin
    .from("registrations")
    .select("id")
    .eq("collected_by_staff_id", crStaffId)
    .eq("status", "approved");

  if (regErr) {
    return NextResponse.json(
      { error: "Failed to verify approved pass count." },
      { status: 500 }
    );
  }

  const regIds = (approvedRegs ?? []).map((r) => r.id);
  const revokedOnlyIds = new Set<string>();
  const activeIds = new Set<string>();
  if (regIds.length > 0) {
    const { data: passRows } = await admin
      .from("passes")
      .select("registration_id, revoked")
      .in("registration_id", regIds);

    for (const p of passRows ?? []) {
      if (p.revoked) {
        revokedOnlyIds.add(p.registration_id);
      } else {
        activeIds.add(p.registration_id);
      }
    }
  }

  const eligibleIds = regIds.filter(
    (id) => activeIds.has(id) || !revokedOnlyIds.has(id)
  );
  const eligibleSet = new Set(eligibleIds);

  let handedOverIds: string[] = [];
  if (handedOver) {
    if (Array.isArray(registrationIds)) {
      handedOverIds = Array.from(
        new Set(registrationIds.filter((id) => eligibleSet.has(id)))
      );
    } else {
      handedOverIds = eligibleIds;
    }
  }

  const finalHandedOver = handedOver && handedOverIds.length > 0;
  const approvedPassCount = handedOverIds.length;
  const nowIso = new Date().toISOString();
  const adminName = auth.profile.full_name || "Admin";

  await writeAuditLog({
    staffId: auth.userId,
    action: finalHandedOver
      ? "CR_PASSES_HANDED_OVER"
      : "CR_PASSES_HANDOVER_UNDONE",
    targetId: crStaffId,
    meta: {
      crStaffId,
      crName: crProfile.full_name,
      crRole: crProfile.role,
      handedOver: finalHandedOver,
      passCount: approvedPassCount,
      registrationIds: handedOverIds,
      adminName,
      notes: notes?.trim() || null,
      at: nowIso,
    },
  });

  return NextResponse.json({
    ok: true,
    crStaffId,
    handedOver: finalHandedOver,
    passCount: approvedPassCount,
    registrationIds: handedOverIds,
    handedOverAt: nowIso,
    handedOverByName: adminName,
  });
}
