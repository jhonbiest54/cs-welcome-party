import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { revalidateAdminAndCrPaths } from "@/lib/admin/sync-cr-handover";
import { issueOrRegeneratePassForRegistration } from "@/lib/pass/renderer";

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
  let ownFeeVerifiedNow = false;
  const isOwnFeeTransfer = Boolean(existing.notes?.includes("[CR_OWN_FEE]"));

  const { data: transferOwnerProf } = await admin
    .from("staff_profiles")
    .select("own_registration_id, role")
    .eq("user_id", existing.cr_staff_id)
    .maybeSingle();
  const ownerRoleTag = transferOwnerProf?.role === "gr" ? "GR" : "CR";

  if (decision === "approve") {
    const handoverNote = [
      `${ownerRoleTag} Transfer (${existing.transfer_method.toUpperCase()})`,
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
          .select("id, reg_id, amount")
          .eq("collected_by_staff_id", existing.cr_staff_id)
          .in("status", ["pending", "resubmit"])
          .order("created_at", { ascending: true }),
      ]);
    const crProf = transferOwnerProf;

    const totalHandedOver = (allHandovers ?? []).reduce(
      (sum, h) => sum + (h.amount || 0),
      0
    );
    const alreadyApprovedTotal = (approvedRegs ?? []).reduce(
      (sum, r) => sum + (r.amount || 0),
      0
    );
    let availableCredit = Math.max(0, totalHandedOver - alreadyApprovedTotal);

    // Only approve the exact student entries tagged in [Students: REG-01, ...]
    // so unchecked students (or an unchecked CR own fee) stay pending/due.
    const taggedMatch = existing.notes?.match(/\[Students:\s*([^\]]+)\]/i);
    const taggedRegIds = new Set(
      (taggedMatch?.[1] ?? "")
        .split(",")
        .map((s: string) => s.trim())
        .filter(Boolean)
    );
    const crOwnRegId = crProf?.own_registration_id ?? null;

    const candidatePending =
      taggedRegIds.size > 0
        ? (pendingRegs ?? []).filter((r) => taggedRegIds.has(r.reg_id))
        : [...(pendingRegs ?? [])].sort((a, b) => {
            if (!isOwnFeeTransfer || !crOwnRegId) return 0;
            const aOwn = a.id === crOwnRegId ? -1 : 0;
            const bOwn = b.id === crOwnRegId ? -1 : 0;
            return aOwn - bOwn;
          });

    const idsToApprove: string[] = [];
    for (const r of candidatePending) {
      if (r.amount <= availableCredit) {
        idsToApprove.push(r.id);
        availableCredit -= r.amount;
      }
    }

    for (const id of idsToApprove) {
      if (crOwnRegId && id === crOwnRegId) {
        ownFeeVerifiedNow = true;
      }
      try {
        await issueOrRegeneratePassForRegistration({
          registrationId: id,
          adminUserId: auth.userId,
        });
        approvedStudentsCount += 1;
      } catch {
        // Fallback: approve row even if card render hit transient storage error
        await admin
          .from("registrations")
          .update({
            status: "approved",
            verified_by: auth.userId,
            verified_at: now,
          })
          .eq("id", id);
        approvedStudentsCount += 1;
      }
    }

    if (ownFeeVerifiedNow || (taggedRegIds.size === 0 && isOwnFeeTransfer)) {
      await writeAuditLog({
        staffId: auth.userId,
        action: "CR_OWN_FEE_VERIFIED",
        targetId: existing.cr_staff_id,
        meta: {
          transferId,
          amount: existing.amount,
          ownRegistrationId: crOwnRegId,
          crRole: transferOwnerProf?.role ?? "cr",
        },
      });
    }
  }

  await writeAuditLog({
    staffId: auth.userId,
    action:
      decision === "approve" ? "CR_TRANSFER_APPROVED" : "CR_TRANSFER_REJECTED",
    targetId: transferId,
    meta: {
      crStaffId: existing.cr_staff_id,
      crRole: transferOwnerProf?.role ?? "cr",
      amount: existing.amount,
      method: existing.transfer_method,
      isOwnFee: isOwnFeeTransfer,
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
