import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface CrCashStats {
  count: number;
  totalCash: number;
}

/**
 * Returns strictly the authenticated CR/GR's own cash submission count and
 * total PKR collected (non-rejected cash rows only). Never leaks student rows.
 */
export async function getCrStats(staffUserId: string): Promise<CrCashStats> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("registrations")
    .select("amount")
    .eq("collected_by_staff_id", staffUserId)
    .eq("pay_method", "cash")
    .neq("status", "rejected");

  if (error || !data) {
    return { count: 0, totalCash: 0 };
  }

  let totalCash = 0;
  for (const row of data) {
    totalCash += Number(row.amount || 0);
  }
  return { count: data.length, totalCash };
}
