import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { revalidateAdminAndCrPaths } from "@/lib/admin/sync-cr-handover";

const reviewTransferSchema = z.object({
  transferId: z.string().uuid(),
  decision: z.enum(["approve", "reject"]),
  adminNotes: z.string().trim().max(300).optional().nullable(),
  adminReceiptPath: z
    .string()
    .trim()
    .optional()
    .nullable()
    .refine((p) => !p || p.startsWith("online/"), {
      message: "Invalid admin receipt path",
    }),
});

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = reviewTransferSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid transfer review payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { transferId, decision, adminNotes, adminReceiptPath } = parsed.data;

  const { data: existing, error: fetchErr } = await admin
    .from("cr_transfers")
    .select("*")
    .eq("id", transferId)
    .maybeSingle();

  if (fetchErr || !existing) {
    return NextResponse.json({ error: "Transfer not found." }, { status: 404 });
  }

  if (existing.status !== "pending") {
    return NextResponse.json(
      { error: `Transfer is already ${existing.status}.` },
      { status: 409 }
    );
  }

  const now = new Date().toISOString();
  const nextStatus = decision === "approve" ? "approved" : "rejected";

  const { error: updateErr } = await admin
    .from("cr_transfers")
    .update({
      status: nextStatus,
      admin_notes: adminNotes || null,
      admin_receipt_path: adminReceiptPath || null,
      reviewed_by: auth.userId,
      reviewed_at: now,
    })
    .eq("id", transferId)
    .eq("status", "pending");

  if (updateErr) {
    return NextResponse.json(
      { error: "Failed to update transfer status." },
      { status: 500 }
    );
  }

  let approvedStudentsCount = 0;

  if (decision === "approve") {
    const handoverNote = [
      `CR Transfer (${existing.transfer_method.toUpperCase()})`,
      existing.trx_id ? `TRX: ${existing.trx_id}` : null,
      adminNotes || existing.notes || null,
    ]
      .filter(Boolean)
      .join(" · ");

    await admin.from("cash_handovers").insert({
      cr_gr_staff_id: existing.cr_staff_id,
      amount: existing.amount,
      received_by: auth.userId,
      notes: handoverNote || null,
      handed_over_at: now,
    });

    // Calculate cumulative settled credit for this CR (total handed over - already approved students)
    const [{ data: allHandovers }, { data: approvedRegs }, { data: pendingRegs }] =
      await Promise.all([
        admin
          .from("cash_handovers")
          .select("amount")
          .eq("cr_gr_staff_id", existing.cr_staff_id),
        admin
          .from("registrations")
          .select("amount")
          .eq("collected_by_staff_id", existing.cr_staff_id)
          .eq("status", "approved"),
        admin
          .from("registrations")
          .select("id, amount")
          .eq("collected_by_staff_id", existing.cr_staff_id)
          .eq("status", "pending")
          .order("created_at", { ascending: true }),
      ]);

    const totalHandedOver = (allHandovers ?? []).reduce(
      (sum, h) => sum + (h.amount || 0),
      0
    );
    const alreadyApprovedTotal = (approvedRegs ?? []).reduce(
      (sum, r) => sum + (r.amount || 0),
      0
    );
    let availableCredit = Math.max(0, totalHandedOver - alreadyApprovedTotal);

    const idsToApprove: string[] = [];
    for (const r of pendingRegs ?? []) {
      if (r.amount <= availableCredit) {
        idsToApprove.push(r.id);
        availableCredit -= r.amount;
      }
    }

    if (idsToApprove.length > 0) {
      await admin
        .from("registrations")
        .update({
          status: "approved",
          verified_by: auth.userId,
          verified_at: now,
        })
        .in("id", idsToApprove);
      approvedStudentsCount = idsToApprove.length;
    }
  }

  await writeAuditLog({
    staffId: auth.userId,
    action:
      decision === "approve" ? "CR_TRANSFER_APPROVED" : "CR_TRANSFER_REJECTED",
    targetId: transferId,
    meta: {
      crStaffId: existing.cr_staff_id,
      amount: existing.amount,
      method: existing.transfer_method,
      hasAdminReceipt: Boolean(adminReceiptPath),
      approvedStudentsCount,
    },
  });

  revalidateAdminAndCrPaths(existing.cr_staff_id);

  return NextResponse.json({
    ok: true,
    status: nextStatus,
    approvedStudentsCount,
  });
}
