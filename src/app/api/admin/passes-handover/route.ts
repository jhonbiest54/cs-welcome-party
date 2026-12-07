import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const passesHandoverSchema = z.object({
  crStaffId: z.string().uuid(),
  handedOver: z.boolean(),
  notes: z.string().max(300).optional(),
});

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

  const { crStaffId, handedOver, notes } = parsed.data;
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
  let approvedPassCount = regIds.length;

  if (regIds.length > 0) {
    const { data: passRows } = await admin
      .from("passes")
      .select("registration_id, revoked")
      .in("registration_id", regIds);

    const revokedOnlyIds = new Set<string>();
    const activeIds = new Set<string>();
    for (const p of passRows ?? []) {
      if (p.revoked) {
        revokedOnlyIds.add(p.registration_id);
      } else {
        activeIds.add(p.registration_id);
      }
    }
    approvedPassCount = regIds.filter(
      (id) => activeIds.has(id) || !revokedOnlyIds.has(id)
    ).length;
  }

  const nowIso = new Date().toISOString();
  const adminName = auth.profile.full_name || "Admin";

  await writeAuditLog({
    staffId: auth.userId,
    action: handedOver ? "CR_PASSES_HANDED_OVER" : "CR_PASSES_HANDOVER_UNDONE",
    targetId: crStaffId,
    meta: {
      crStaffId,
      crName: crProfile.full_name,
      crRole: crProfile.role,
      handedOver,
      passCount: approvedPassCount,
      adminName,
      notes: notes?.trim() || null,
      at: nowIso,
    },
  });

  return NextResponse.json({
    ok: true,
    crStaffId,
    handedOver,
    passCount: approvedPassCount,
    handedOverAt: nowIso,
    handedOverByName: adminName,
  });
}
