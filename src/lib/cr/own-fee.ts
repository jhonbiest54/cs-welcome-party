import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type CrOwnFeeStatus = "due" | "pending_verification" | "verified";

export const CR_OWN_FEE_TAG = "[CR_OWN_FEE]";

export interface CrOwnFeeState {
  status: CrOwnFeeStatus;
  ownRegistrationId: string | null;
}

/**
 * Resolves CR/GR own party fee status across a batch of CR user IDs:
 * - "verified": linked own_registration_id is approved OR an approved cr_transfer has [CR_OWN_FEE]
 * - "pending_verification": a pending cr_transfer has [CR_OWN_FEE]
 * - "due": neither approved nor pending CR own fee transfer
 */
export async function getCrOwnFeeStates(
  crUserIds: string[]
): Promise<Record<string, CrOwnFeeState>> {
  const result: Record<string, CrOwnFeeState> = {};
  if (crUserIds.length === 0) return result;

  const uniqueIds = Array.from(new Set(crUserIds));
  for (const id of uniqueIds) {
    result[id] = { status: "due", ownRegistrationId: null };
  }

  const admin = createSupabaseAdminClient();
  const [{ data: profiles }, { data: transfers }] = await Promise.all([
    admin
      .from("staff_profiles")
      .select("user_id, own_registration_id")
      .in("user_id", uniqueIds),
    admin
      .from("cr_transfers")
      .select("cr_staff_id, status, notes")
      .in("cr_staff_id", uniqueIds)
      .in("status", ["pending", "approved"]),
  ]);

  const ownRegIds = (profiles ?? [])
    .map((p) => p.own_registration_id)
    .filter((id): id is string => Boolean(id));

  const regStatusMap = new Map<string, string>();
  if (ownRegIds.length > 0) {
    const { data: ownRegs } = await admin
      .from("registrations")
      .select("id, status")
      .in("id", ownRegIds);
    for (const r of ownRegs ?? []) {
      regStatusMap.set(r.id, r.status);
    }
  }

  for (const p of profiles ?? []) {
    result[p.user_id] = {
      status:
        p.own_registration_id && regStatusMap.get(p.own_registration_id) === "approved"
          ? "verified"
          : "due",
      ownRegistrationId: p.own_registration_id,
    };
  }

  for (const t of transfers ?? []) {
    const isOwnTransfer = Boolean(t.notes?.includes(CR_OWN_FEE_TAG));
    if (!isOwnTransfer) continue;
    const current = result[t.cr_staff_id];
    if (!current) continue;
    if (t.status === "approved") {
      current.status = "verified";
    } else if (t.status === "pending" && current.status !== "verified") {
      current.status = "pending_verification";
    }
  }

  return result;
}
