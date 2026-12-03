import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { parseTransferNotes } from "@/lib/format/transfer-notes";
import { getDueReminderCooldowns } from "@/lib/notifications/service";
import {
  DUE_NOTIFY_COOLDOWN_MS,
  formatCooldownRemaining,
} from "@/lib/notifications/cooldown";

const schema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("all_due"),
  }),
  z.object({
    mode: z.literal("single"),
    crStaffId: z.string().uuid(),
  }),
]);

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Invalid notification request." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();

  const [
    { data: settings },
    { data: crProfiles },
    { data: crRegs },
    { data: handovers },
    { data: transfers },
  ] = await Promise.all([
    admin
      .from("event_settings")
      .select("fee_amount")
      .eq("id", 1)
      .maybeSingle(),
    admin
      .from("staff_profiles")
      .select("user_id, full_name, role, active, own_registration_id")
      .in("role", ["cr", "gr"])
      .eq("active", true),
    admin
      .from("registrations")
      .select("id, collected_by_staff_id, amount, status")
      .not("collected_by_staff_id", "is", null)
      .neq("status", "rejected"),
    admin.from("cash_handovers").select("cr_gr_staff_id, amount"),
    admin
      .from("cr_transfers")
      .select("cr_staff_id, status, notes")
      .eq("status", "pending"),
  ]);

  const feeAmount = settings?.fee_amount ?? 2000;
  const singleCrId =
    parsed.data.mode === "single" ? parsed.data.crStaffId : null;
  const targetProfiles = singleCrId
    ? (crProfiles ?? []).filter((p) => p.user_id === singleCrId)
    : (crProfiles ?? []);

  if (parsed.data.mode === "single" && targetProfiles.length === 0) {
    return NextResponse.json(
      { ok: false, error: "CR/GR account not found or inactive." },
      { status: 404 }
    );
  }

  const dueCrs: Array<{
    userId: string;
    fullName: string;
    role: string;
    outstanding: number;
    ownFeeDue: boolean;
    totalDue: number;
  }> = [];

  for (const p of targetProfiles) {
    const collected = (crRegs ?? [])
      .filter((r) => r.collected_by_staff_id === p.user_id)
      .reduce((sum, r) => sum + r.amount, 0);
    const handedOver = (handovers ?? [])
      .filter((h) => h.cr_gr_staff_id === p.user_id)
      .reduce((sum, h) => sum + h.amount, 0);
    const outstanding = Math.max(0, collected - handedOver);

    const ownReg = p.own_registration_id
      ? (crRegs ?? []).find((r) => r.id === p.own_registration_id)
      : undefined;
    const hasPendingOwnTransfer = (transfers ?? []).some(
      (t) =>
        t.cr_staff_id === p.user_id && parseTransferNotes(t.notes).isOwnFee
    );
    const ownFeeDue =
      ownReg?.status !== "approved" && !hasPendingOwnTransfer;

    if (outstanding > 0 || ownFeeDue) {
      const totalDue = Math.max(outstanding, ownFeeDue ? feeAmount : 0);
      dueCrs.push({
        userId: p.user_id,
        fullName: p.full_name,
        role: p.role,
        outstanding,
        ownFeeDue,
        totalDue,
      });
    }
  }

  if (dueCrs.length === 0) {
    if (parsed.data.mode === "single") {
      return NextResponse.json(
        { ok: false, error: "This CR/GR has no pending dues." },
        { status: 400 }
      );
    }
    return NextResponse.json({
      ok: true,
      notifiedCount: 0,
      message: "All active CRs & GRs are already cleared.",
    });
  }

  const nowMs = Date.now();
  const activeCooldowns = await getDueReminderCooldowns();
  const eligibleDueCrs = dueCrs.filter((cr) => {
    const until = activeCooldowns[cr.userId];
    return !until || until <= nowMs;
  });

  if (eligibleDueCrs.length === 0) {
    if (parsed.data.mode === "single") {
      const targetId = dueCrs[0].userId;
      const until = activeCooldowns[targetId];
      const rem = formatCooldownRemaining(until, nowMs) ?? "soon";
      return NextResponse.json(
        {
          ok: false,
          error: `Cooldown active. Next due notification available in ${rem}.`,
          cooldownUntilByCr: activeCooldowns,
        },
        { status: 429 }
      );
    }
    const earliestUntil = Math.min(
      ...dueCrs
        .map((c) => activeCooldowns[c.userId] ?? Infinity)
        .filter((v) => Number.isFinite(v))
    );
    const rem = formatCooldownRemaining(earliestUntil, nowMs) ?? "soon";
    return NextResponse.json(
      {
        ok: false,
        error: `All due CRs & GRs are in 6-hour cooldown. Next notify in ${rem}.`,
        cooldownUntilByCr: activeCooldowns,
      },
      { status: 429 }
    );
  }

  await Promise.all(
    eligibleDueCrs.map((cr) => {
      const roleLabel = cr.role.toUpperCase();
      const msg =
        cr.ownFeeDue && cr.outstanding <= feeAmount
          ? `Your ${roleLabel} fee (${cr.totalDue.toLocaleString()} PKR) is due. Please submit payment via Cash or Online Transfer ASAP.`
          : `You have ${cr.totalDue.toLocaleString()} PKR pending in ${roleLabel} collections/dues. Please settle via Cash or Online Transfer ASAP.`;
      return writeAuditLog({
        staffId: auth.userId,
        action: "CR_DUE_PAYMENT_REMINDER",
        targetId: cr.userId,
        meta: {
          crName: cr.fullName,
          outstanding: cr.outstanding,
          ownFeeDue: cr.ownFeeDue,
          totalDue: cr.totalDue,
          message: msg,
        },
      });
    })
  );

  const nextCooldownUntil = nowMs + DUE_NOTIFY_COOLDOWN_MS;
  const updatedCooldowns: Record<string, number> = { ...activeCooldowns };
  for (const cr of eligibleDueCrs) {
    updatedCooldowns[cr.userId] = nextCooldownUntil;
  }

  return NextResponse.json({
    ok: true,
    notifiedCount: eligibleDueCrs.length,
    notifiedIds: eligibleDueCrs.map((c) => c.userId),
    notifiedNames: eligibleDueCrs.map((c) => c.fullName),
    cooldownUntilByCr: updatedCooldowns,
  });
}
