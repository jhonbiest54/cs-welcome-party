import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const uuidSchema = z.string().uuid();

const updateExpenseSchema = z
  .object({
    title: z.string().trim().min(2).max(120).optional(),
    category: z
      .enum([
        "hall_booking",
        "hall_extra_charges",
        "band_music",
        "singer_artist",
        "hosting_anchor",
        "food_catering",
        "decor_stage",
        "sound_lighting",
        "printing_passes",
        "photography_media",
        "transport_logistics",
        "custom",
      ])
      .optional(),
    customCategoryLabel: z.string().trim().max(60).nullable().optional(),
    vendorName: z.string().trim().max(100).nullable().optional(),
    amount: z.number().int().positive().max(50_000_000).optional(),
    paySource: z.enum(["cash", "online"]).optional(),
    paymentAccountId: z.string().uuid().nullable().optional(),
    receiptPath: z
      .string()
      .trim()
      .max(240)
      .refine((v) => !v || v.startsWith("expenses/") || v.startsWith("online/"), {
        message: "Invalid receipt storage path.",
      })
      .nullable()
      .optional(),
    status: z.enum(["planned", "paid", "reimbursed"]).optional(),
    notes: z.string().trim().max(500).nullable().optional(),
    incurredAt: z.string().datetime({ offset: true }).optional(),
  })
  .refine(
    (data) =>
      data.category !== "custom" ||
      Boolean(data.customCategoryLabel && data.customCategoryLabel.trim().length > 0),
    {
      message: "Custom category label is required when category is Custom.",
      path: ["customCategoryLabel"],
    }
  );

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid expense ID." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = updateExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid update payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from("party_expenses")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Expense not found." }, { status: 404 });
  }

  const d = parsed.data;
  const nextCategory = d.category ?? existing.category;
  const nextCustomLabel =
    nextCategory === "custom"
      ? (d.customCategoryLabel !== undefined
          ? d.customCategoryLabel?.trim() || null
          : existing.custom_category_label)
      : null;

  if (nextCategory === "custom" && !nextCustomLabel) {
    return NextResponse.json(
      { error: "Custom category label is required." },
      { status: 400 }
    );
  }

  const nextPaySource = d.paySource ?? existing.pay_source;
  const { data: updated, error } = await admin
    .from("party_expenses")
    .update({
      ...(d.title !== undefined ? { title: d.title } : {}),
      ...(d.category !== undefined ? { category: d.category } : {}),
      custom_category_label: nextCustomLabel,
      ...(d.vendorName !== undefined ? { vendor_name: d.vendorName?.trim() || null } : {}),
      ...(d.amount !== undefined ? { amount: d.amount } : {}),
      ...(d.paySource !== undefined ? { pay_source: d.paySource } : {}),
      payment_account_id:
        nextPaySource === "online"
          ? d.paymentAccountId !== undefined
            ? d.paymentAccountId
            : existing.payment_account_id
          : null,
      ...(d.receiptPath !== undefined ? { receipt_path: d.receiptPath } : {}),
      ...(d.status !== undefined ? { status: d.status } : {}),
      ...(d.notes !== undefined ? { notes: d.notes?.trim() || null } : {}),
      ...(d.incurredAt !== undefined ? { incurred_at: d.incurredAt } : {}),
    })
    .eq("id", id)
    .select("*")
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: "Could not update expense entry." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    staffId: auth.userId,
    action: "UPDATE_EXPENSE",
    targetId: updated.id,
    meta: {
      title: updated.title,
      category: updated.category,
      amount: updated.amount,
      paySource: updated.pay_source,
      status: updated.status,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/admin/expenses");
  revalidatePath("/admin/activity");

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid expense ID." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from("party_expenses")
    .select("id, title, amount, category, pay_source, receipt_path")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Expense not found." }, { status: 404 });
  }

  const { error } = await admin.from("party_expenses").delete().eq("id", id);
  if (error) {
    return NextResponse.json(
      { error: "Could not delete expense entry." },
      { status: 500 }
    );
  }

  if (existing.receipt_path) {
    await admin.storage
      .from("receipts")
      .remove([existing.receipt_path])
      .catch(() => undefined);
  }

  await writeAuditLog({
    staffId: auth.userId,
    action: "DELETE_EXPENSE",
    targetId: existing.id,
    meta: {
      title: existing.title,
      category: existing.category,
      amount: existing.amount,
      paySource: existing.pay_source,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/admin/expenses");
  revalidatePath("/admin/activity");

  return NextResponse.json({ ok: true });
}
