import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";

const staffActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add_allowlist"),
    email: z.string().trim().email().toLowerCase(),
    fullName: z.string().trim().min(2).max(80),
    role: z.enum(["cr", "gr"]),
    assignedProgram: z.enum(["bscs", "bsai", "bsse", "bscys"]),
    assignedSemester: z.coerce.number().int().refine((v) => [1, 3, 5, 7].includes(v)),
    assignedSection: z.enum(["A", "B", "C"]),
  }),
  z.object({
    action: z.literal("toggle_allowlist"),
    id: z.string().uuid(),
    active: z.boolean(),
  }),
  z.object({
    action: z.literal("cr_onboarding"),
    userId: z.string().uuid(),
    decision: z.enum(["approve_for_fee", "activate", "reject"]),
    reason: z.string().trim().max(300).optional(),
  }),
  z.object({
    action: z.literal("create_staff"),
    email: z.string().trim().email().toLowerCase(),
    password: z.string().min(8).max(128),
    fullName: z.string().trim().min(2).max(80),
    role: z.enum(["scanner", "admin"]),
  }),
  z.object({
    action: z.literal("toggle_staff_active"),
    userId: z.string().uuid(),
    active: z.boolean(),
  }),
]);

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi({ superAdminOnly: true });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = staffActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid staff action." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const data = parsed.data;

  if (data.action === "add_allowlist") {
    const { data: row, error } = await admin
      .from("staff_allowlist")
      .upsert(
        {
          email: data.email,
          full_name: data.fullName,
          role: data.role,
          assigned_program: data.assignedProgram,
          assigned_semester: data.assignedSemester,
          assigned_section: data.assignedSection,
          active: true,
          added_by: auth.userId,
        },
        { onConflict: "email" }
      )
      .select("*")
      .single();

    if (error || !row) {
      return NextResponse.json(
        { error: "Could not save allowlist entry." },
        { status: 500 }
      );
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: "ALLOWLIST_UPSERT",
      targetId: row.id,
      meta: { email: data.email, role: data.role },
    });
    return NextResponse.json({ ok: true, allowlist: row });
  }

  if (data.action === "toggle_allowlist") {
    const { error } = await admin
      .from("staff_allowlist")
      .update({ active: data.active })
      .eq("id", data.id);
    if (error) {
      return NextResponse.json({ error: "Update failed." }, { status: 500 });
    }
    await writeAuditLog({
      staffId: auth.userId,
      action: "ALLOWLIST_TOGGLE",
      targetId: data.id,
      meta: { active: data.active },
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "cr_onboarding") {
    const updatePayload =
      data.decision === "approve_for_fee"
        ? { onboarding_status: "fee_required" as const, active: false, reject_reason: null }
        : data.decision === "activate"
          ? { onboarding_status: "active" as const, active: true, reject_reason: null }
          : {
              onboarding_status: "rejected" as const,
              active: false,
              reject_reason: data.reason || "Application declined by administrator",
            };

    const { error } = await admin
      .from("staff_profiles")
      .update(updatePayload)
      .eq("user_id", data.userId)
      .in("role", ["cr", "gr"]);

    if (error) {
      return NextResponse.json(
        { error: "Could not update CR/GR onboarding status." },
        { status: 500 }
      );
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: "CR_ONBOARDING_DECISION",
      targetId: data.userId,
      meta: { decision: data.decision, reason: data.reason },
    });
    return NextResponse.json({ ok: true });
  }

  if (data.action === "create_staff") {
    const { data: created, error: authErr } = await admin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
    });
    if (authErr || !created.user) {
      return NextResponse.json(
        { error: authErr?.message ?? "Failed to create auth account." },
        { status: 400 }
      );
    }

    const { error: profErr } = await admin.from("staff_profiles").insert({
      user_id: created.user.id,
      email: data.email,
      full_name: data.fullName,
      role: data.role,
      onboarding_status: "active",
      active: true,
    });

    if (profErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return NextResponse.json(
        { error: "Failed to create staff profile." },
        { status: 500 }
      );
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: "CREATE_STAFF_ACCOUNT",
      targetId: created.user.id,
      meta: { email: data.email, role: data.role },
    });
    return NextResponse.json({ ok: true, userId: created.user.id });
  }

  // toggle_staff_active
  if (data.userId === auth.userId && !data.active) {
    return NextResponse.json(
      { error: "You cannot deactivate your own active super_admin account." },
      { status: 400 }
    );
  }

  const { error } = await admin
    .from("staff_profiles")
    .update({ active: data.active })
    .eq("user_id", data.userId);
  if (error) {
    return NextResponse.json({ error: "Failed to update staff status." }, { status: 500 });
  }

  await writeAuditLog({
    staffId: auth.userId,
    action: "STAFF_TOGGLE_ACTIVE",
    targetId: data.userId,
    meta: { active: data.active },
  });
  return NextResponse.json({ ok: true });
}
