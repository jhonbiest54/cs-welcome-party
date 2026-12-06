import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getCrOwnFeeStates } from "@/lib/cr/own-fee";
import { parseTransferNotes } from "@/lib/format/transfer-notes";
import {
  CashHandoverClient,
  type AdminCrTransferItem,
  type CrCashSummaryItem,
} from "@/components/admin/CashHandoverClient";
import { getDueReminderCooldowns } from "@/lib/notifications/service";
import {
  buildLatestRequestMap,
  compareByLatestRequestDesc,
} from "@/lib/admin/sort-cr-requests";

export const dynamic = "force-dynamic";

export default async function AdminCashPage() {
  const profile = await requireStaffPage(["admin", "super_admin"]);
  const admin = createSupabaseAdminClient();

  const [
    { data: settings },
    { data: crList },
    { data: cashRegs },
    { data: handovers },
    { data: crTransfers },
    { data: dmRows },
    { data: usersPage },
  ] = await Promise.all([
    admin
      .from("event_settings")
      .select("cr_passes_enabled")
      .eq("id", 1)
      .maybeSingle(),
    admin
      .from("staff_profiles")
      .select(
        "user_id, full_name, role, assigned_program, assigned_semester, assigned_section, created_at"
      )
      .in("role", ["cr", "gr"]),
    admin
      .from("registrations")
      .select("id, reg_id, full_name, phone, cnic, collected_by_staff_id, amount, status, created_at")
      .eq("pay_method", "cash")
      .neq("status", "rejected")
      .order("created_at", { ascending: true }),
    admin
      .from("cash_handovers")
      .select("id, cr_gr_staff_id, amount, notes, handed_over_at")
      .order("handed_over_at", { ascending: false })
      .limit(30),
    admin
      .from("cr_transfers")
      .select("*")
      .order("created_at", { ascending: false }),
    admin
      .from("audit_log")
      .select("id, at, action, target_id, staff_id, meta")
      .in("action", ["CR_DIRECT_MESSAGE", "CR_DIRECT_MESSAGE_SEEN"])
      .order("at", { ascending: false })
      .limit(800),
    admin.auth.admin.listUsers({ page: 1, perPage: 200 }),
  ]);

  const lastReadByUser = new Map<string, number>();
  for (const authUser of usersPage?.users ?? []) {
    const uMeta = (authUser.user_metadata as Record<string, unknown> | undefined) ?? {};
    if (typeof uMeta.notifications_last_read_at === "number") {
      lastReadByUser.set(authUser.id, uMeta.notifications_last_read_at);
    }
  }

  const orderedDmRows = [...(dmRows ?? [])].reverse();
  const dmSeenMap = new Map<string, string>();
  for (const row of orderedDmRows) {
    if (row.action !== "CR_DIRECT_MESSAGE_SEEN") continue;
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    const dmId =
      typeof meta.dmAuditId === "string"
        ? meta.dmAuditId
        : typeof meta.dmAuditId === "number"
          ? String(meta.dmAuditId)
          : "";
    if (dmId && !dmSeenMap.has(dmId)) {
      dmSeenMap.set(dmId, typeof meta.seenAt === "string" ? meta.seenAt : row.at);
    }
  }

  const directMessagesByCr = new Map<
    string,
    Array<{
      id: string;
      messageNumber: number;
      title: string;
      message: string;
      priority: "normal" | "urgent";
      senderName: string;
      at: string;
      seen: boolean;
      seenAt: string | null;
    }>
  >();
  for (const row of orderedDmRows) {
    if (row.action !== "CR_DIRECT_MESSAGE" || !row.target_id) continue;
    const list = directMessagesByCr.get(row.target_id) ?? [];
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    const msgNum =
      typeof meta.messageNumber === "number" && meta.messageNumber > 0
        ? meta.messageNumber
        : list.length + 1;
    const explicitSeenAt = dmSeenMap.get(String(row.id)) ?? null;
    const crLastReadMs = lastReadByUser.get(row.target_id) ?? 0;
    const sentAtMs = new Date(row.at).getTime();
    const implicitSeenAt =
      !explicitSeenAt &&
      crLastReadMs > 0 &&
      Number.isFinite(sentAtMs) &&
      crLastReadMs >= sentAtMs
        ? new Date(crLastReadMs).toISOString()
        : null;
    const seenAt = explicitSeenAt ?? implicitSeenAt;
    list.push({
      id: String(row.id),
      messageNumber: msgNum,
      title:
        typeof meta.title === "string" && meta.title.trim()
          ? meta.title.trim()
          : "Direct Notice from Admin",
      message: typeof meta.message === "string" ? meta.message : "",
      priority: meta.priority === "urgent" ? "urgent" : "normal",
      senderName:
        typeof meta.senderName === "string" && meta.senderName.trim()
          ? meta.senderName.trim()
          : "Administration",
      at: row.at,
      seen: Boolean(seenAt),
      seenAt,
    });
    directMessagesByCr.set(row.target_id, list);
  }

  const latestRequestByCr = buildLatestRequestMap(crTransfers ?? []);
  const staffMap = new Map((crList ?? []).map((c) => [c.user_id, c.full_name]));
  const [ownFeeStates, initialDueCooldowns] = await Promise.all([
    getCrOwnFeeStates((crList ?? []).map((c) => c.user_id)),
    getDueReminderCooldowns(),
  ]);

  const rows: CrCashSummaryItem[] = (crList ?? [])
    .map((cr) => {
      const entries = (cashRegs ?? []).filter(
        (r) => r.collected_by_staff_id === cr.user_id
      );
      const collected = entries.reduce((acc, r) => acc + r.amount, 0);
      const approvedTotal = entries
        .filter((r) => r.status === "approved")
        .reduce((acc, r) => acc + r.amount, 0);
      const approvedTransfers = (crTransfers ?? []).filter(
        (t) => t.cr_staff_id === cr.user_id && t.status === "approved"
      );
      const handedOver = approvedTransfers.reduce((acc, t) => acc + t.amount, 0);
      const settledCash = approvedTransfers
        .filter((t) => t.transfer_method === "cash")
        .reduce((acc, t) => acc + t.amount, 0);
      const settledOnline = approvedTransfers
        .filter((t) => t.transfer_method !== "cash")
        .reduce((acc, t) => acc + t.amount, 0);
      const availableCredit = Math.max(0, handedOver - approvedTotal);
      const photoReadyPendingIds = entries
        .filter((r) => r.status === "pending")
        .map((r) => r.id);

      const pendingTransfers = (crTransfers ?? [])
        .filter((t) => t.cr_staff_id === cr.user_id && t.status === "pending")
        .map((t) => ({
          id: t.id,
          amount: t.amount,
          transferMethod: t.transfer_method,
          trxId: t.trx_id,
        }));

      return {
        userId: cr.user_id,
        fullName: cr.full_name,
        role: cr.role as "cr" | "gr",
        classLabel: `${(cr.assigned_program ?? "").toUpperCase()} Sem ${cr.assigned_semester ?? ""} (${cr.assigned_section ?? ""})`,
        totalStudents: entries.length,
        photoReadyPendingIds,
        collected,
        handedOver,
        settledCash,
        settledOnline,
        availableCredit,
        outstanding: Math.max(0, collected - handedOver),
        ownFeeStatus: ownFeeStates[cr.user_id]?.status ?? "due",
        latestRequestAt: latestRequestByCr.get(cr.user_id) ?? null,
        pendingTransfers,
        sentMessages: [...(directMessagesByCr.get(cr.user_id) ?? [])].reverse(),
      };
    })
    .sort((a, b) =>
      compareByLatestRequestDesc(
        { latestRequestAt: a.latestRequestAt, fullName: a.fullName },
        { latestRequestAt: b.latestRequestAt, fullName: b.fullName }
      )
    );

  const recentHandovers = (handovers ?? []).map((h) => ({
    id: h.id,
    crName: staffMap.get(h.cr_gr_staff_id) ?? h.cr_gr_staff_id,
    amount: h.amount,
    notes: h.notes,
    handedOverAt: h.handed_over_at,
  }));

  const transfers: AdminCrTransferItem[] = await Promise.all(
    (crTransfers ?? []).slice(0, 50).map(async (t) => {
      const [receiptSigned, adminReceiptSigned] = await Promise.all([
        t.receipt_path
          ? admin.storage.from("receipts").createSignedUrl(t.receipt_path, 300)
          : Promise.resolve({ data: null }),
        t.admin_receipt_path
          ? admin.storage.from("receipts").createSignedUrl(t.admin_receipt_path, 300)
          : Promise.resolve({ data: null }),
      ]);
      const parsedNotes = parseTransferNotes(t.notes);
      const taggedSet = new Set(parsedNotes.studentCodes);
      return {
        id: t.id,
        crStaffId: t.cr_staff_id,
        crName: staffMap.get(t.cr_staff_id) ?? t.cr_staff_id,
        amount: t.amount,
        transferMethod: t.transfer_method,
        trxId: t.trx_id,
        notes: t.notes,
        isOwnFee: parsedNotes.isOwnFee,
        status: t.status,
        adminNotes: t.admin_notes,
        createdAt: t.created_at,
        receiptUrl: receiptSigned.data?.signedUrl ?? null,
        adminReceiptUrl: adminReceiptSigned.data?.signedUrl ?? null,
        pendingStudents: (cashRegs ?? [])
          .filter(
            (r) =>
              r.collected_by_staff_id === t.cr_staff_id &&
              r.status === "pending" &&
              (taggedSet.size === 0 || taggedSet.has(r.reg_id))
          )
          .map((r) => ({
            id: r.id,
            fullName: r.full_name,
            phone: r.phone,
            cnic: r.cnic,
            amount: r.amount,
          })),
      };
    })
  );

  return (
    <CashHandoverClient
      rows={rows}
      recentHandovers={recentHandovers}
      transfers={transfers}
      initialDueCooldowns={initialDueCooldowns}
      initialCrPassesEnabled={settings?.cr_passes_enabled ?? false}
      isSuperAdmin={profile.role === "super_admin"}
    />
  );
}
