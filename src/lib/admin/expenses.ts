import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  Database,
  ExpenseCategory,
  ExpensePaySource,
  ExpenseStatus,
} from "@/types/database";

export type PartyExpenseRow = Database["public"]["Tables"]["party_expenses"]["Row"];

export const EXPENSE_CATEGORIES: Array<{
  value: ExpenseCategory;
  label: string;
  hint: string;
}> = [
  { value: "hall_booking", label: "Hall Booking", hint: "Main marquee / auditorium rent & advance" },
  {
    value: "hall_extra_charges",
    label: "Hall Extra Charges",
    hint: "Generator, overtime, security, cleaning, crockery",
  },
  { value: "band_music", label: "Band / Live Music", hint: "Live band, instruments & stage crew" },
  { value: "singer_artist", label: "Singer / Guest Artist", hint: "Solo singer, performer or guest appearance" },
  { value: "hosting_anchor", label: "Hosting / Anchor / MC", hint: "Event host, anchor & stage coordination" },
  { value: "food_catering", label: "Food & Catering", hint: "Dinner, refreshments, water & serving staff" },
  { value: "decor_stage", label: "Stage & Decor", hint: "Backdrop, lighting arch, flowers & seating" },
  { value: "sound_lighting", label: "Sound & Lighting", hint: "DJ sound, trusses, spotlights & mics" },
  { value: "printing_passes", label: "Printing & Passes", hint: "Physical passes, lanyards, banners & flexes" },
  { value: "photography_media", label: "Photography & Media", hint: "DSLR coverage, reels, drone & editing" },
  { value: "transport_logistics", label: "Transport & Logistics", hint: "Artist/equipment transport & fuel" },
  { value: "custom", label: "Custom Expense", hint: "Enter a custom category label" },
];

export function getExpenseCategoryLabel(
  category: ExpenseCategory,
  customLabel?: string | null
): string {
  if (category === "custom" && customLabel && customLabel.trim()) {
    return customLabel.trim();
  }
  return (
    EXPENSE_CATEGORIES.find((c) => c.value === category)?.label ??
    category.replace(/_/g, " ")
  );
}

export interface EventFinanceSummary {
  onlineCollectedTotal: number;
  physicalCashHandedOver: number;
  crCashCollectedTotal: number;
  totalCrSettled: number;
  cashOutstanding: number;
  totalVerifiedInflow: number;
  cashPaidExpenses: number;
  onlinePaidExpenses: number;
  totalPaidExpenses: number;
  plannedExpenses: number;
  reimbursedExpenses: number;
  netCashInHand: number;
  netOnlineBalance: number;
  netSurplusDeficit: number;
  topCategories: Array<{
    category: ExpenseCategory;
    label: string;
    paidAmount: number;
    plannedAmount: number;
  }>;
}

export function calculateOutflowsAndNet(params: {
  onlineCollectedTotal: number;
  physicalCashHandedOver: number;
  crCashCollectedTotal: number;
  totalCrSettled: number;
  cashOutstanding: number;
  expenses: Array<{
    category: ExpenseCategory;
    custom_category_label?: string | null;
    amount: number;
    pay_source: ExpensePaySource;
    status: ExpenseStatus;
  }>;
}): EventFinanceSummary {
  let cashPaidExpenses = 0;
  let onlinePaidExpenses = 0;
  let plannedExpenses = 0;
  let reimbursedExpenses = 0;

  const catTotals = new Map<
    string,
    { category: ExpenseCategory; label: string; paidAmount: number; plannedAmount: number }
  >();

  for (const exp of params.expenses) {
    const amt = Number(exp.amount || 0);
    if (exp.status === "planned") {
      plannedExpenses += amt;
    } else {
      if (exp.status === "reimbursed") {
        reimbursedExpenses += amt;
      }
      if (exp.pay_source === "cash") {
        cashPaidExpenses += amt;
      } else {
        onlinePaidExpenses += amt;
      }
    }

    const label = getExpenseCategoryLabel(exp.category, exp.custom_category_label);
    const key = `${exp.category}:${label.toLowerCase()}`;
    const entry = catTotals.get(key) ?? {
      category: exp.category,
      label,
      paidAmount: 0,
      plannedAmount: 0,
    };
    if (exp.status === "planned") {
      entry.plannedAmount += amt;
    } else {
      entry.paidAmount += amt;
    }
    catTotals.set(key, entry);
  }

  const totalPaidExpenses = cashPaidExpenses + onlinePaidExpenses;
  const totalVerifiedInflow =
    params.onlineCollectedTotal + params.physicalCashHandedOver;
  const netCashInHand = params.physicalCashHandedOver - cashPaidExpenses;
  const netOnlineBalance = params.onlineCollectedTotal - onlinePaidExpenses;
  const netSurplusDeficit = totalVerifiedInflow - totalPaidExpenses;

  const topCategories = Array.from(catTotals.values()).sort(
    (a, b) => b.paidAmount - a.paidAmount || b.plannedAmount - a.plannedAmount
  );

  return {
    onlineCollectedTotal: params.onlineCollectedTotal,
    physicalCashHandedOver: params.physicalCashHandedOver,
    crCashCollectedTotal: params.crCashCollectedTotal,
    totalCrSettled: params.totalCrSettled,
    cashOutstanding: params.cashOutstanding,
    totalVerifiedInflow,
    cashPaidExpenses,
    onlinePaidExpenses,
    totalPaidExpenses,
    plannedExpenses,
    reimbursedExpenses,
    netCashInHand,
    netOnlineBalance,
    netSurplusDeficit,
    topCategories,
  };
}

export async function getEventFinanceSummary(): Promise<EventFinanceSummary> {
  const admin = createSupabaseAdminClient();
  const [
    { data: registrations },
    { data: handovers },
    { data: crTransfers },
    { data: expenses },
  ] = await Promise.all([
    admin.from("registrations").select("status, pay_method, amount"),
    admin.from("cash_handovers").select("amount"),
    admin.from("cr_transfers").select("amount, transfer_method, status"),
    admin
      .from("party_expenses")
      .select("category, custom_category_label, amount, pay_source, status"),
  ]);

  const nonRejected = (registrations ?? []).filter((r) => r.status !== "rejected");
  const transferList = crTransfers ?? [];

  const studentOnlineCollected = nonRejected
    .filter((r) => r.pay_method !== "cash")
    .reduce((acc, r) => acc + r.amount, 0);
  const crOnlineSettled = transferList
    .filter((t) => t.status === "approved" && t.transfer_method !== "cash")
    .reduce((acc, t) => acc + t.amount, 0);
  const onlineCollectedTotal = studentOnlineCollected + crOnlineSettled;

  const crCashCollectedTotal = nonRejected
    .filter((r) => r.pay_method === "cash")
    .reduce((acc, r) => acc + r.amount, 0);
  const crCashHandoversOnly = transferList
    .filter((t) => t.status === "approved" && t.transfer_method === "cash")
    .reduce((acc, t) => acc + t.amount, 0);
  const cashApprovedTotal = nonRejected
    .filter((r) => r.pay_method === "cash" && r.status === "approved")
    .reduce((acc, r) => acc + r.amount, 0);
  const totalCrSettled = Math.max(
    (handovers ?? []).reduce((acc, h) => acc + h.amount, 0),
    crCashHandoversOnly + crOnlineSettled,
    cashApprovedTotal
  );
  const physicalCashHandedOver = Math.max(0, totalCrSettled - crOnlineSettled);
  const cashOutstanding = Math.max(0, crCashCollectedTotal - totalCrSettled);

  return calculateOutflowsAndNet({
    onlineCollectedTotal,
    physicalCashHandedOver,
    crCashCollectedTotal,
    totalCrSettled,
    cashOutstanding,
    expenses: expenses ?? [],
  });
}
