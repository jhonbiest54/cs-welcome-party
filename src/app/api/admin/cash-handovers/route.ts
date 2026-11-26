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
