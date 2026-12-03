import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { normalizePakPhone } from "@/lib/validation/upload";
import { detectAccountDuplicate } from "@/lib/validation/staff-duplicates";
import { recordStaffPasswordSnapshot } from "@/lib/security/staff-credential-vault";

const staffActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add_allowlist"),
    email: z.string().trim().email().toLowerCase(),
    phone: z.string().trim().min(10, "Enter a valid mobile number").max(20),
    password: z.string().min(8).max(128).default("Awkum123"),
    fullName: z.string().trim().min(2).max(80),
    role: z.enum(["cr", "gr"]).default("cr"),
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
  z.object({
    action: z.literal("reset_password"),
    userId: z.string().uuid(),
    newPassword: z.string().min(8).max(128),
  }),
  z.object({
    action: z.literal("delete_staff"),
    userId: z.string().uuid(),
  }),
]);

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const isSuperAdmin = auth.profile.role === "super_admin";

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

  if (data.action !== "cr_onboarding" && !isSuperAdmin) {
    return NextResponse.json(
      { error: "Super Admin access required for this action." },
      { status: 403 }
    );
  }

  if (data.action === "add_allowlist") {
    const cleanPhone = normalizePakPhone(data.phone);
    if (!cleanPhone) {
      return NextResponse.json(
        { error: "Enter a valid Pakistani mobile number (e.g. 03001234567)." },
        { status: 400 }
      );
    }

    // Immediate strict duplicate check across existing profiles & allowlist (Zaid Ali CR exception applies)
    const [{ data: existingProfiles }, { data: existingAllowlist }] =
      await Promise.all([
        admin
          .from("staff_profiles")
          .select(
            "user_id, email, full_name, role, phone, assigned_program, assigned_semester, assigned_section, onboarding_status"
          ),
        admin
          .from("staff_allowlist")
          .select(
            "id, email, full_name, role, assigned_program, assigned_semester, assigned_section, active"
          ),
      ]);

    const duplicateError = detectAccountDuplicate(
      {
        email: data.email,
        fullName: data.fullName,
        role: data.role,
        phone: cleanPhone,
        assignedProgram: data.assignedProgram,
        assignedSemester: data.assignedSemester,
        assignedSection: data.assignedSection,
      },
      existingProfiles ?? [],
      existingAllowlist ?? []
    );

    if (duplicateError) {
      return NextResponse.json({ error: duplicateError }, { status: 409 });
    }

    const { data: row, error } = await admin
      .from("staff_allowlist")
      .insert({
        email: data.email,
        full_name: data.fullName,
        role: data.role,
        assigned_program: data.assignedProgram,
        assigned_semester: data.assignedSemester,
        assigned_section: data.assignedSection,
        active: true,
        added_by: auth.userId,
      })
      .select("*")
      .single();

    if (error || !row) {
      if (error?.code === "23505") {
        return NextResponse.json(
          {
            error:
              "Duplicate CR/GR account or section assignment rejected. Only Zaid Ali (CR) may hold an exception.",
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "Could not save allowlist entry." },
        { status: 500 }
      );
    }

    const { data: created, error: createErr } =
      await admin.auth.admin.createUser({
        email: data.email,
        password: data.password,
        email_confirm: true,
        user_metadata: {
          must_change_password: false,
          onboarding_seen: false,
        },
      });
    if (createErr || !created.user) {
      await admin.from("staff_allowlist").delete().eq("id", row.id);
      const isEmailDup = createErr?.message?.toLowerCase().includes("already");
      return NextResponse.json(
        {
          error: isEmailDup
            ? `Duplicate account blocked: email "${data.email}" is already registered.`
            : createErr?.message ?? "Could not create CR/GR login account.",
        },
        { status: isEmailDup ? 409 : 400 }
      );
    }
    const targetUserId = created.user.id;

    const { error: profErr } = await admin.from("staff_profiles").insert({
      user_id: targetUserId,
      email: data.email,
      phone: cleanPhone,
      full_name: data.fullName,
      role: data.role,
      assigned_program: data.assignedProgram,
      assigned_semester: data.assignedSemester,
      assigned_section: data.assignedSection,
      onboarding_status: "active",
      active: true,
    });

    if (profErr) {
      await admin.auth.admin.deleteUser(targetUserId).catch(() => null);
      await admin.from("staff_allowlist").delete().eq("id", row.id);
      if (profErr.code === "23505") {
        return NextResponse.json(
          {
            error:
              "Duplicate CR/GR account rejected. Each CR/GR can only hold one account (except Zaid Ali CR).",
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "Failed to activate CR/GR profile." },
        { status: 500 }
      );
    }

    await recordStaffPasswordSnapshot(targetUserId, data.password, auth.userId);

    await writeAuditLog({
      staffId: auth.userId,
      action: "ALLOWLIST_UPSERT",
      targetId: row.id,
      meta: { email: data.email, role: data.role, userId: targetUserId },
    });
    revalidatePath("/admin/staff");
    revalidatePath("/admin/registrations");
    return NextResponse.json({ ok: true, allowlist: row, userId: targetUserId });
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
    const { data: targetCr } = await admin
      .from("staff_profiles")
      .select(
        "user_id, email, full_name, role, assigned_program, assigned_semester, assigned_section"
      )
      .eq("user_id", data.userId)
      .in("role", ["cr", "gr"])
      .maybeSingle();

    if (!targetCr) {
      return NextResponse.json(
        { error: "CR/GR account not found." },
        { status: 404 }
      );
    }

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

    // Keep staff_allowlist in sync whenever a CR/GR applicant is approved or activated
    if (
      (data.decision === "activate" || data.decision === "approve_for_fee") &&
      targetCr.assigned_program &&
      targetCr.assigned_semester &&
      targetCr.assigned_section
    ) {
      await admin.from("staff_allowlist").upsert(
        {
          email: targetCr.email.toLowerCase(),
          full_name: targetCr.full_name,
          role: targetCr.role === "gr" ? "gr" : "cr",
          assigned_program: targetCr.assigned_program,
          assigned_semester: targetCr.assigned_semester,
          assigned_section: targetCr.assigned_section,
          active: true,
          added_by: auth.userId,
        },
        { onConflict: "email" }
      );
    } else if (data.decision === "reject") {
      await admin
        .from("staff_allowlist")
        .update({ active: false })
        .eq("email", targetCr.email.toLowerCase());
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: "CR_ONBOARDING_DECISION",
      targetId: data.userId,
      meta: { decision: data.decision, reason: data.reason, email: targetCr.email },
    });
    revalidatePath("/admin/staff");
    return NextResponse.json({ ok: true });
  }

  if (data.action === "create_staff") {
    const [{ data: existingProfiles }, { data: existingAllowlist }] =
      await Promise.all([
        admin
          .from("staff_profiles")
          .select("user_id, email, full_name, role, onboarding_status"),
        admin.from("staff_allowlist").select("id, email, full_name, role, active"),
      ]);

    const duplicateError = detectAccountDuplicate(
      {
        email: data.email,
        fullName: data.fullName,
        role: data.role,
      },
      existingProfiles ?? [],
      existingAllowlist ?? []
    );

    if (duplicateError) {
      return NextResponse.json({ error: duplicateError }, { status: 409 });
    }

    const assignedAt = new Date();
    const assignedAtMs = assignedAt.getTime();

    const { data: created, error: authErr } = await admin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata:
        data.role === "admin"
          ? {
              notifications_since_ms: assignedAtMs,
              notifications_last_read_at: assignedAtMs,
            }
          : undefined,
    });
    if (authErr || !created.user) {
      const isEmailDup = authErr?.message?.toLowerCase().includes("already");
      return NextResponse.json(
        {
          error: isEmailDup
            ? `Duplicate account blocked: email "${data.email}" is already registered.`
            : authErr?.message ?? "Failed to create auth account.",
        },
        { status: isEmailDup ? 409 : 400 }
      );
    }

    const { error: profErr } = await admin.from("staff_profiles").insert({
      user_id: created.user.id,
      email: data.email,
      full_name: data.fullName,
      role: data.role,
      onboarding_status: "active",
      active: true,
      created_at: assignedAt.toISOString(),
    });

    if (profErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      return NextResponse.json(
        { error: "Failed to create staff profile." },
        { status: 500 }
      );
    }

    await recordStaffPasswordSnapshot(
      created.user.id,
      data.password,
      auth.userId
    );

    await writeAuditLog({
      staffId: auth.userId,
      action: "CREATE_STAFF_ACCOUNT",
      targetId: created.user.id,
      meta: { email: data.email, role: data.role },
    });
    revalidatePath("/admin/staff");
    return NextResponse.json({ ok: true, userId: created.user.id });
  }

  if (data.action === "reset_password") {
    const { data: userLookup } = await admin.auth.admin.getUserById(data.userId);
    const existingMeta =
      (userLookup.user?.user_metadata as Record<string, unknown> | undefined) ??
      {};

    const { error: pwErr } = await admin.auth.admin.updateUserById(
      data.userId,
      {
        password: data.newPassword,
        user_metadata: {
          ...existingMeta,
          must_change_password: false,
        },
      }
    );
    if (pwErr) {
      return NextResponse.json(
        { error: pwErr.message ?? "Failed to update account password." },
        { status: 500 }
      );
    }

    await recordStaffPasswordSnapshot(
      data.userId,
      data.newPassword,
      auth.userId
    );

    await writeAuditLog({
      staffId: auth.userId,
      action: "STAFF_PASSWORD_RESET",
      targetId: data.userId,
      meta: { bySuperAdmin: true },
    });
    revalidatePath("/admin/staff");
    return NextResponse.json({ ok: true });
  }

  if (data.action === "delete_staff") {
    if (data.userId === auth.userId) {
      return NextResponse.json(
        { error: "You cannot delete your own active account." },
        { status: 400 }
      );
    }

    const { data: targetProfile } = await admin
      .from("staff_profiles")
      .select("user_id, email, full_name, role")
      .eq("user_id", data.userId)
      .maybeSingle();

    if (!targetProfile) {
      return NextResponse.json(
        { error: "Staff account not found." },
        { status: 404 }
      );
    }

    if (targetProfile.role === "super_admin") {
      return NextResponse.json(
        { error: "Super Admin accounts cannot be deleted." },
        { status: 403 }
      );
    }

    // Reassign actor/reviewer references to current Super Admin so FK ON DELETE RESTRICT stays valid,
    // and remove account-owned rows & allowlist entries.
    await Promise.all([
      admin
        .from("scan_logs")
        .update({ staff_id: null })
        .eq("staff_id", data.userId),
      admin
        .from("passes")
        .update({ scanned_by: null })
        .eq("scanned_by", data.userId),
      admin
        .from("registrations")
        .update({ verified_by: null })
        .eq("verified_by", data.userId),
      admin
        .from("cr_transfers")
        .update({ reviewed_by: null })
        .eq("reviewed_by", data.userId),
      admin
        .from("cash_handovers")
        .update({ received_by: auth.userId })
        .eq("received_by", data.userId),
      admin
        .from("payment_accounts")
        .update({ updated_by: auth.userId })
        .eq("updated_by", data.userId),
      admin
        .from("audit_log")
        .update({ staff_id: auth.userId })
        .eq("staff_id", data.userId),
      admin
        .from("staff_allowlist")
        .update({ added_by: auth.userId })
        .eq("added_by", data.userId),
      admin
        .from("staff_profiles")
        .update({ own_registration_id: null })
        .eq("user_id", data.userId),
    ]);

    // Check if the deleted CR/GR collected student registrations or transfers; remove their transfers & detach or delete owned pending rows
    await Promise.all([
      admin.from("cash_handovers").delete().eq("cr_gr_staff_id", data.userId),
      admin.from("cr_transfers").delete().eq("cr_staff_id", data.userId),
    ]);

    const { data: collectedRegs } = await admin
      .from("registrations")
      .select("id")
      .eq("collected_by_staff_id", data.userId);

    const collectedIds = (collectedRegs ?? []).map((r) => r.id);
    if (collectedIds.length > 0) {
      await admin.from("scan_logs").delete().in("registration_id", collectedIds);
      await admin.from("passes").delete().in("registration_id", collectedIds);
      await admin.from("registrations").delete().in("id", collectedIds);
    }

    await admin
      .from("staff_allowlist")
      .delete()
      .eq("email", targetProfile.email.toLowerCase());

    const { error: delProfErr } = await admin
      .from("staff_profiles")
      .delete()
      .eq("user_id", data.userId);

    if (delProfErr) {
      return NextResponse.json(
        { error: `Failed to delete profile: ${delProfErr.message}` },
        { status: 500 }
      );
    }

    await admin.auth.admin.deleteUser(data.userId).catch(() => null);

    await writeAuditLog({
      staffId: auth.userId,
      action: "STAFF_ACCOUNT_DELETED",
      targetId: data.userId,
      meta: {
        email: targetProfile.email,
        fullName: targetProfile.full_name,
        role: targetProfile.role,
        removedRegistrations: collectedIds.length,
      },
    });
    revalidatePath("/admin/staff");
    revalidatePath("/admin/cash");
    revalidatePath("/admin/registrations");
    return NextResponse.json({ ok: true });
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
