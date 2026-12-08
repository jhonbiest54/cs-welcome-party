import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getEventFinanceSummary } from "@/lib/admin/expenses";
import {
  ExpensesManagerClient,
  type ExpenseClientItem,
} from "@/components/admin/ExpensesManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminExpensesPage() {
  await requireStaffPage(["admin", "super_admin"]);
  const admin = createSupabaseAdminClient();

  const [{ data: expenses }, { data: staffRows }, { data: accounts }, summary] =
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

  const staffMap = new Map(
    (staffRows ?? []).map((s) => [s.user_id, s.full_name])
  );
  const accountMap = new Map(
    (accounts ?? []).map((a) => [a.id, `${a.label} (${a.account_number})`])
  );

  const items: ExpenseClientItem[] = await Promise.all(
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

  return (
    <ExpensesManagerClient
      initialItems={items}
      initialSummary={summary}
      accounts={accounts ?? []}
    />
  );
}
