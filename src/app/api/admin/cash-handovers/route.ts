import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";

const schema = z.object({
  crGrStaffId: z.string().uuid("Select a valid CR/GR staff member"),
  amount: z.coerce.number().int().positive("Amount must be greater than 0"),
  notes: z.string().trim().max(300).optional().default(""),
});

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid handover input." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: crRow } = await admin
    .from("staff_profiles")
    .select("user_id, role, full_name")
    .eq("user_id", parsed.data.crGrStaffId)
    .in("role", ["cr", "gr"])
    .maybeSingle();

  if (!crRow) {
    return NextResponse.json(
      { error: "Selected staff member is not a CR/GR." },
      { status: 404 }
    );
  }

  const [{ data: cashRegs }, { data: existingHandovers }] = await Promise.all([
    admin
      .from("registrations")
      .select("amount")
      .eq("pay_method", "cash")
      .eq("collected_by_staff_id", crRow.user_id)
      .neq("status", "rejected"),
    admin
      .from("cash_handovers")
      .select("amount")
      .eq("cr_gr_staff_id", crRow.user_id),
  ]);

  const totalCollected = (cashRegs ?? []).reduce((acc, r) => acc + r.amount, 0);
  const totalHandedOver = (existingHandovers ?? []).reduce(
    (acc, h) => acc + h.amount,
    0
  );
  const outstanding = Math.max(0, totalCollected - totalHandedOver);

  if (outstanding <= 0) {
    return NextResponse.json(
      { error: "All cash for this CR/GR is already settled (0 PKR outstanding)." },
      { status: 400 }
    );
  }

  if (parsed.data.amount > outstanding) {
    return NextResponse.json(
      {
        error: `Amount exceeds outstanding cash (${outstanding.toLocaleString()} PKR).`,
      },
      { status: 400 }
    );
  }

  const { data: inserted, error } = await admin
    .from("cash_handovers")
    .insert({
      cr_gr_staff_id: crRow.user_id,
      amount: parsed.data.amount,
      received_by: auth.userId,
      notes: parsed.data.notes || null,
    })
    .select("*")
    .single();

  if (error || !inserted) {
    return NextResponse.json(
      { error: "Failed to record cash handover." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    staffId: auth.userId,
    action: "RECORD_CASH_HANDOVER",
    targetId: crRow.user_id,
    meta: {
      handoverId: inserted.id,
      amount: parsed.data.amount,
      notes: parsed.data.notes,
    },
  });

  return NextResponse.json({ ok: true, handover: inserted });
}
