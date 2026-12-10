import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { revalidateAdminAndCrPaths } from "@/lib/admin/sync-cr-handover";
import { issueOrRegeneratePassForRegistration } from "@/lib/pass/renderer";
import { sendPushToRegistrations } from "@/lib/notifications/web-push";
import { normalizePakPhone } from "@/lib/validation/upload";
import { normalizeStudentName } from "@/lib/validation/registration";

function normalizeCnicOptional(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length !== 13) return null;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reject"),
    id: z.string().uuid(),
    reason: z.string().trim().min(3, "Reason is required").max(400),
  }),
  z.object({
    action: z.literal("resubmit"),
    id: z.string().uuid(),
    reason: z.string().trim().min(3, "Reason is required").max(400),
  }),
  z.object({
    action: z.literal("override_fee"),
    id: z.string().uuid(),
    newAmount: z.coerce.number().int().min(0).max(50000),
    reason: z.string().trim().min(3, "Reason is required").max(400),
  }),
  z.object({
    action: z.literal("reissue_qr"),
    id: z.string().uuid(),
  }),
  z.object({
    action: z.literal("edit_student"),
    id: z.string().uuid(),
    fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(100),
    regId: z.string().trim().min(4, "Registration ID is required.").max(32),
    program: z.enum(["bscs", "bsai", "bsse", "bscys"]),
    semester: z.coerce.number().int().min(1).max(8),
    section: z.enum(["A", "B", "C"]),
    phone: z.string().trim().min(10, "Enter a valid Pakistani mobile number.").max(20),
    cnic: z.string().trim().max(20).nullable().optional(),
    email: z.string().trim().max(120).nullable().optional(),
  }),
]);

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid action payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const data = parsed.data;

  if (data.action === "reject" || data.action === "resubmit") {
    const nextStatus = data.action === "reject" ? "rejected" : "resubmit";

    const { data: existingReg } = await admin
      .from("registrations")
      .select("id, reg_id, full_name, status, amount, pay_method, collected_by_staff_id")
      .eq("id", data.id)
      .maybeSingle();

    if (!existingReg) {
      return NextResponse.json(
        { error: "Registration not found." },
        { status: 404 }
      );
    }

    const { error } = await admin
      .from("registrations")
      .update({
        status: nextStatus,
        reject_reason: data.reason,
        verified_by: auth.userId,
        verified_at: new Date().toISOString(),
      })
      .eq("id", data.id);

    if (error) {
      return NextResponse.json(
        { error: "Failed to update registration status." },
        { status: 500 }
      );
    }

    if (nextStatus === "rejected" || existingReg.status === "approved") {
      await admin
        .from("passes")
        .update({ revoked: true })
        .eq("registration_id", data.id);
    }

    let reversedPaymentAmount = 0;
    if (
      existingReg.status === "approved" &&
      (nextStatus === "rejected" || nextStatus === "resubmit") &&
      existingReg.collected_by_staff_id &&
      existingReg.amount > 0
    ) {
      const crId = existingReg.collected_by_staff_id;
      const [{ data: approvedTransfers }, { data: handovers }, { data: crProf }] =
        await Promise.all([
          admin
            .from("cr_transfers")
            .select("id, amount, notes, admin_notes")
            .eq("cr_staff_id", crId)
            .eq("status", "approved")
            .order("reviewed_at", { ascending: false })
            .order("created_at", { ascending: false }),
          admin
            .from("cash_handovers")
            .select("id, amount, notes")
            .eq("cr_gr_staff_id", crId)
            .order("handed_over_at", { ascending: false }),
          admin
            .from("staff_profiles")
            .select("own_registration_id, role")
            .eq("user_id", crId)
            .maybeSingle(),
        ]);

      // Prioritize transfers that explicitly tagged this registration's reg_id
      const orderedTransfers = [...(approvedTransfers ?? [])].sort((a, b) => {
        const aMatch = a.notes?.includes(existingReg.reg_id) ? 1 : 0;
        const bMatch = b.notes?.includes(existingReg.reg_id) ? 1 : 0;
        return bMatch - aMatch;
      });

      let remTransfer = existingReg.amount;
      for (const tr of orderedTransfers) {
        if (remTransfer <= 0) break;
        const trAmount = Number(tr.amount || 0);
        if (trAmount <= 0) continue;

        if (trAmount > remTransfer) {
          const noteSuffix = `[Adjusted -${remTransfer} PKR: ${existingReg.reg_id} rejected]`;
          const nextAdminNote = tr.admin_notes
            ? `${tr.admin_notes} · ${noteSuffix}`
            : noteSuffix;
          await admin
            .from("cr_transfers")
            .update({
              amount: trAmount - remTransfer,
              admin_notes: nextAdminNote,
            })
            .eq("id", tr.id);
          reversedPaymentAmount += remTransfer;
          remTransfer = 0;
        } else {
          const noteSuffix = `[Reversed: ${existingReg.reg_id} rejected]`;
          const nextAdminNote = tr.admin_notes
            ? `${tr.admin_notes} · ${noteSuffix}`
            : noteSuffix;
          await admin
            .from("cr_transfers")
            .update({
              status: "rejected",
              admin_notes: nextAdminNote,
            })
            .eq("id", tr.id);
          reversedPaymentAmount += trAmount;
          remTransfer -= trAmount;
        }
      }

      let remHandover = existingReg.amount;
      for (const h of handovers ?? []) {
        if (remHandover <= 0) break;
        const hAmount = Number(h.amount || 0);
        if (hAmount <= 0) continue;

        if (hAmount > remHandover) {
          const noteSuffix = `[Adjusted -${remHandover} PKR: ${existingReg.reg_id} rejected]`;
          const nextNote = h.notes ? `${h.notes} · ${noteSuffix}` : noteSuffix;
          await admin
            .from("cash_handovers")
            .update({
              amount: hAmount - remHandover,
              notes: nextNote,
            })
            .eq("id", h.id);
          remHandover = 0;
        } else {
          await admin.from("cash_handovers").delete().eq("id", h.id);
          remHandover -= hAmount;
        }
      }

      if (crProf?.own_registration_id === existingReg.id) {
        await writeAuditLog({
          staffId: auth.userId,
          action: "CR_OWN_FEE_REVERSED",
          targetId: crId,
          meta: {
            registrationId: existingReg.id,
            regId: existingReg.reg_id,
            amount: existingReg.amount,
            crRole: crProf.role,
          },
        });
      }
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: nextStatus === "rejected" ? "REJECT_REGISTRATION" : "REQUEST_RESUBMIT",
      targetId: data.id,
      meta: {
        reason: data.reason,
        previousStatus: existingReg.status,
        regId: existingReg.reg_id,
        ...(reversedPaymentAmount > 0 ? { reversedPaymentAmount } : {}),
      },
    });

    revalidateAdminAndCrPaths(existingReg.collected_by_staff_id);
    revalidatePath(`/admin/registrations/${data.id}`);
    revalidatePath("/admin/expenses");
    revalidatePath("/admin/activity");
    revalidatePath("/status");

    void sendPushToRegistrations([data.id], {
      title:
        nextStatus === "rejected"
          ? "Registration Update"
          : "Action Needed on Registration",
      body:
        nextStatus === "rejected"
          ? `Your registration (${existingReg.reg_id}) was not approved. Reason: ${data.reason}`
          : `Please update/resubmit your details for ${existingReg.reg_id}: ${data.reason}`,
      url: `/status?regId=${encodeURIComponent(existingReg.reg_id)}`,
      tag: `reg-action-${existingReg.reg_id}`,
    }).catch(() => {});

    return NextResponse.json({
      ok: true,
      status: nextStatus,
      reversedPaymentAmount,
    });
  }

  if (data.action === "override_fee") {
    if (auth.profile.role !== "super_admin") {
      return NextResponse.json(
        { error: "Only Super Admin can override registration fees." },
        { status: 403 }
      );
    }

    const { data: current } = await admin
      .from("registrations")
      .select("amount, collected_by_staff_id")
      .eq("id", data.id)
      .single();

    if (!current) {
      return NextResponse.json(
        { error: "Registration not found." },
        { status: 404 }
      );
    }

    const { error } = await admin
      .from("registrations")
      .update({ amount: data.newAmount })
      .eq("id", data.id);

    if (error) {
      return NextResponse.json(
        { error: "Failed to override fee amount." },
        { status: 500 }
      );
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: "OVERRIDE_FEE",
      targetId: data.id,
      meta: {
        previousAmount: current.amount,
        newAmount: data.newAmount,
        reason: data.reason,
      },
    });

    revalidateAdminAndCrPaths(current.collected_by_staff_id);
    revalidatePath(`/admin/registrations/${data.id}`);
    revalidatePath("/admin/expenses");
    revalidatePath("/admin/activity");

    return NextResponse.json({ ok: true, amount: data.newAmount });
  }

  if (data.action === "edit_student") {
    const cleanPhone = normalizePakPhone(data.phone);
    if (!cleanPhone) {
      return NextResponse.json(
        { error: "Enter a valid Pakistani mobile number (e.g. 03001234567)." },
        { status: 400 }
      );
    }

    const rawCnic = (data.cnic ?? "").trim();
    const cleanCnic = rawCnic ? normalizeCnicOptional(rawCnic) : null;
    if (rawCnic && !cleanCnic) {
      return NextResponse.json(
        { error: "Enter a valid 13-digit CNIC (e.g. 16101-1234567-1)." },
        { status: 400 }
      );
    }

    const rawEmail = (data.email ?? "").trim();
    if (rawEmail && !z.string().email().safeParse(rawEmail).success) {
      return NextResponse.json(
        { error: "Enter a valid email address." },
        { status: 400 }
      );
    }
    const cleanEmail = rawEmail ? rawEmail.toLowerCase() : null;

    const cleanRegId = data.regId
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, "");
    if (cleanRegId.length < 4) {
      return NextResponse.json(
        { error: "Registration ID must be at least 4 alphanumeric characters." },
        { status: 400 }
      );
    }

    const { data: current } = await admin
      .from("registrations")
      .select("id, reg_id, full_name, program, semester, section, phone, cnic, email, status")
      .eq("id", data.id)
      .maybeSingle();

    if (!current) {
      return NextResponse.json(
        { error: "Registration not found." },
        { status: 404 }
      );
    }

    if (cleanRegId !== current.reg_id) {
      const { data: dupReg } = await admin
        .from("registrations")
        .select("id")
        .eq("reg_id", cleanRegId)
        .neq("id", data.id)
        .maybeSingle();
      if (dupReg) {
        return NextResponse.json(
          { error: "Another student already has this Registration ID." },
          { status: 409 }
        );
      }
    }

    const cleanFullName = data.fullName.trim().replace(/\s+/g, " ");
    const { error: updErr } = await admin
      .from("registrations")
      .update({
        full_name: cleanFullName,
        normalized_name: normalizeStudentName(cleanFullName),
        reg_id: cleanRegId,
        program: data.program,
        semester: data.semester,
        section: data.section,
        phone: cleanPhone,
        cnic: cleanCnic,
        email: cleanEmail,
      })
      .eq("id", data.id);

    if (updErr) {
      return NextResponse.json(
        { error: "Failed to save updated student details." },
        { status: 500 }
      );
    }

    let passSynced = false;
    const { data: existingPass } = await admin
      .from("passes")
      .select("registration_id, revoked")
      .eq("registration_id", data.id)
      .maybeSingle();

    if (current.status === "approved" || (existingPass && !existingPass.revoked)) {
      try {
        await issueOrRegeneratePassForRegistration({
          registrationId: data.id,
          adminUserId: auth.userId,
          rotateSalt: false,
        });
        passSynced = true;
      } catch {
        // Record updated; pass sync skipped if portrait missing
      }
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: "EDIT_STUDENT_RECORD",
      targetId: data.id,
      meta: {
        regId: cleanRegId,
        fullName: cleanFullName,
        previousRegId: current.reg_id,
        previousName: current.full_name,
        passSynced,
      },
    });

    revalidatePath("/admin");
    revalidatePath("/admin/registrations");
    revalidatePath(`/admin/registrations/${data.id}`);
    revalidatePath("/admin/cash");
    revalidatePath("/admin/scans");
    revalidatePath("/admin/activity");
    revalidatePath("/cr");
    revalidatePath("/cr/status");
    revalidatePath("/status");

    return NextResponse.json({
      ok: true,
      passSynced,
      updated: {
        id: data.id,
        regId: cleanRegId,
        fullName: cleanFullName,
        program: data.program,
        semester: data.semester,
        section: data.section,
        phone: cleanPhone,
        cnic: cleanCnic,
        email: cleanEmail,
      },
    });
  }

  // reissue_qr
  try {
    const result = await issueOrRegeneratePassForRegistration({
      registrationId: data.id,
      adminUserId: auth.userId,
      rotateSalt: true,
    });

    await writeAuditLog({
      staffId: auth.userId,
      action: "REISSUE_QR",
      targetId: data.id,
      meta: { regId: result.regId, cardPath: result.cardPath },
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "REISSUE_FAILED";
    return NextResponse.json(
      {
        error:
          msg === "MISSING_PHOTO"
            ? "Cannot reissue pass without a portrait photo."
            : "Failed to reissue QR pass.",
      },
      { status: msg === "MISSING_PHOTO" ? 400 : 500 }
    );
  }
}
