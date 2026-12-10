import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { getEventFinanceSummary } from "@/lib/admin/expenses";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const expenseCategoryEnum = z.enum([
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
]);

const createExpenseSchema = z
  .object({
    title: z.string().trim().min(2, "Title must be at least 2 characters").max(120),
    category: expenseCategoryEnum,
    customCategoryLabel: z.string().trim().max(60).nullable().optional(),
    vendorName: z.string().trim().max(100).nullable().optional(),
    amount: z.number().int().positive("Amount must be greater than 0").max(50_000_000),
    paySource: z.enum(["cash", "online"]),
    paymentAccountId: z.string().uuid().nullable().optional(),
    receiptPath: z
      .string()
      .trim()
      .max(240)
      .refine(
        (v) =>
          !v ||
          /^(?:expenses|online)\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/i.test(v),
        {
          message: "Invalid receipt storage path.",
        }
      )
      .nullable()
      .optional(),
    status: z.enum(["planned", "paid", "reimbursed"]).default("paid"),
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

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const admin = createSupabaseAdminClient();
  const [{ data: expenses, error }, { data: staffRows }, { data: accounts }, summary] =
    await Promise.all([
      admin
        .from("party_expenses")
        .select("*")
        .order("incurred_at", { ascending: false })
        .order("created_at", { ascending: false }),
      admin.from("staff_profiles").select("user_id, full_name"),
      admin
        .from("payment_accounts")
        .select("id, label, method, account_number")
        .eq("active", true)
        .order("sort_order", { ascending: true }),
      getEventFinanceSummary(),
    ]);

  if (error) {
    return NextResponse.json(
      { error: "Failed to load party expenses." },
      { status: 500 }
    );
  }

  const staffMap = new Map(
    (staffRows ?? []).map((s) => [s.user_id, s.full_name])
  );
  const accountMap = new Map(
    (accounts ?? []).map((a) => [a.id, `${a.label} (${a.account_number})`])
  );

  const items = await Promise.all(
    (expenses ?? []).map(async (exp) => {
      let receiptUrl: string | null = null;
      if (exp.receipt_path) {
        const { data: signed } = await admin.storage
          .from("receipts")
          .createSignedUrl(exp.receipt_path, 300);
        receiptUrl = signed?.signedUrl ?? null;
      }
      return {
        id: exp.id,
        title: exp.title,
        category: exp.category,
        customCategoryLabel: exp.custom_category_label,
        vendorName: exp.vendor_name,
        amount: exp.amount,
        paySource: exp.pay_source,
        paymentAccountId: exp.payment_account_id,
        paymentAccountLabel: exp.payment_account_id
          ? accountMap.get(exp.payment_account_id) ?? null
          : null,
        receiptPath: exp.receipt_path,
        receiptUrl,
        status: exp.status,
        notes: exp.notes,
        incurredAt: exp.incurred_at,
        recordedBy: exp.recorded_by,
        recordedByName: staffMap.get(exp.recorded_by) ?? "Admin",
        createdAt: exp.created_at,
      };
    })
  );

  return NextResponse.json(
    { ok: true, items, summary, accounts: accounts ?? [] },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = createExpenseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid expense payload." },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const admin = createSupabaseAdminClient();

  const { data: inserted, error } = await admin
    .from("party_expenses")
    .insert({
      title: d.title,
      category: d.category,
      custom_category_label:
        d.category === "custom" ? d.customCategoryLabel?.trim() || null : null,
      vendor_name: d.vendorName?.trim() || null,
      amount: d.amount,
      pay_source: d.paySource,
      payment_account_id: d.paySource === "online" ? d.paymentAccountId ?? null : null,
      receipt_path: d.receiptPath ?? null,
      status: d.status,
      notes: d.notes?.trim() || null,
      incurred_at: d.incurredAt ?? new Date().toISOString(),
      recorded_by: auth.userId,
    })
    .select("*")
    .single();

  if (error || !inserted) {
    return NextResponse.json(
      { error: "Could not save expense entry." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    staffId: auth.userId,
    action: "CREATE_EXPENSE",
    targetId: inserted.id,
    meta: {
      title: inserted.title,
      category: inserted.category,
      customCategoryLabel: inserted.custom_category_label,
      amount: inserted.amount,
      paySource: inserted.pay_source,
      status: inserted.status,
      vendorName: inserted.vendor_name,
    },
  });

  revalidatePath("/admin");
  revalidatePath("/admin/expenses");
  revalidatePath("/admin/activity");

  return NextResponse.json({ ok: true, id: inserted.id }, { status: 201 });
}
