import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getCrOwnFeeStates } from "@/lib/cr/own-fee";
import { parseTransferNotes, resolveEffectivePayMethod } from "@/lib/format/transfer-notes";
import {
  CashHandoverClient,
  type AdminCrTransferItem,
  type CrCashSummaryItem,
  type PassesHandoverItem,
} from "@/components/admin/CashHandoverClient";
import { getDueReminderCooldowns } from "@/lib/notifications/service";
import {
  buildLatestRequestMap,
  compareByLatestRequestDesc,
} from "@/lib/admin/sort-cr-requests";
import { getDownloadedPassIdsState } from "@/lib/admin/pass-print-state";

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
    { data: approvedCrRegs },
    { data: passesAuditRows },
    downloadState,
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
      .select("id, reg_id, full_name, phone, cnic, collected_by_staff_id, amount, status, pay_method, created_at")
      .not("collected_by_staff_id", "is", null)
      .order("created_at", { ascending: true }),
    admin
      .from("cash_handovers")
      .select("id, cr_gr_staff_id, amount, notes, handed_over_at")
      .order("handed_over_at", { ascending: false })
      .limit(1000),
    admin
      .from("cr_transfers")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1000),
    admin
      .from("audit_log")
      .select("id, at, action, target_id, staff_id, meta")
      .in("action", ["CR_DIRECT_MESSAGE", "CR_DIRECT_MESSAGE_SEEN"])
      .order("at", { ascending: false })
      .limit(800),
    admin.auth.admin.listUsers({ page: 1, perPage: 200 }),
    admin
      .from("registrations")
      .select("id, collected_by_staff_id")
      .eq("status", "approved")
      .not("collected_by_staff_id", "is", null),
    admin
      .from("audit_log")
      .select("id, at, action, target_id, staff_id, meta")
      .in("action", [
        "PASSES_ZIP_DOWNLOADED",
        "CR_PASSES_HANDED_OVER",
        "CR_PASSES_HANDOVER_UNDONE",
      ])
      .order("at", { ascending: false })
      .limit(500),
    getDownloadedPassIdsState(),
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
      const allAssigned = (cashRegs ?? []).filter(
        (r) => r.collected_by_staff_id === cr.user_id
      );
      const entries = allAssigned.filter(
        (r) => r.pay_method === "cash" && r.status !== "rejected"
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

      const approvedCount = allAssigned.filter((r) => r.status === "approved").length;
      const pendingCount = allAssigned.filter((r) => r.status === "pending").length;
      const resubmitCount = allAssigned.filter((r) => r.status === "resubmit").length;
      const rejectedCount = allAssigned.filter((r) => r.status === "rejected").length;

      const pendingTransfers = (crTransfers ?? [])
        .filter((t) => t.cr_staff_id === cr.user_id && t.status === "pending")
        .map((t) => ({
          id: t.id,
          amount: t.amount,
          transferMethod: resolveEffectivePayMethod(t.transfer_method, t.notes),
          trxId: t.trx_id,
        }));

      return {
        userId: cr.user_id,
        fullName: cr.full_name,
        role: cr.role as "cr" | "gr",
        classLabel: `${(cr.assigned_program ?? "").toUpperCase()} Sem ${cr.assigned_semester ?? ""} (${cr.assigned_section ?? ""})`,
        totalStudents: entries.length,
        approvedCount,
        pendingCount,
        resubmitCount,
        rejectedCount,
        students: allAssigned.map((s) => ({
          id: s.id,
          regId: s.reg_id,
          fullName: s.full_name,
          status: s.status,
          amount: s.amount,
          payMethod: s.pay_method,
        })),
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

  const approvedRegIdsByCr = new Map<string, string[]>();
  for (const reg of approvedCrRegs ?? []) {
    if (!reg.collected_by_staff_id) continue;
    const list = approvedRegIdsByCr.get(reg.collected_by_staff_id) ?? [];
    list.push(reg.id);
    approvedRegIdsByCr.set(reg.collected_by_staff_id, list);
  }

  let globalZipDownloadedAt: string | null = null;
  const crZipDownloadedAt = new Map<string, string>();
  const crPassHandoverMap = new Map<
    string,
    {
      handedOver: boolean;
      at: string;
      byName: string;
      count: number;
    }
  >();

  for (const row of passesAuditRows ?? []) {
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    if (row.action === "PASSES_ZIP_DOWNLOADED") {
      if (!row.target_id) {
        if (!globalZipDownloadedAt) globalZipDownloadedAt = row.at;
      } else if (!crZipDownloadedAt.has(row.target_id)) {
        crZipDownloadedAt.set(row.target_id, row.at);
      }
      continue;
    }
    if (
      (row.action === "CR_PASSES_HANDED_OVER" ||
        row.action === "CR_PASSES_HANDOVER_UNDONE") &&
      row.target_id &&
      !crPassHandoverMap.has(row.target_id)
    ) {
      const handedOver = row.action === "CR_PASSES_HANDED_OVER";
      const count = Array.isArray(meta.registrationIds)
        ? meta.registrationIds.length
        : typeof meta.passCount === "number" && Number.isFinite(meta.passCount)
          ? meta.passCount
          : 0;
      const byName =
        typeof meta.adminName === "string" && meta.adminName.trim()
          ? meta.adminName.trim()
          : "Admin";
      crPassHandoverMap.set(row.target_id, {
        handedOver,
        at: typeof meta.at === "string" ? meta.at : row.at,
        byName,
        count,
      });
    }
  }

  const passesHandoverRows: PassesHandoverItem[] = rows.map((cr) => {
    const approvedIdsForCr = approvedRegIdsByCr.get(cr.userId) ?? [];
    const approvedPassCount = approvedIdsForCr.length;
    const handover = crPassHandoverMap.get(cr.userId);
    const handedOver = handover?.handedOver ?? false;
    const handedOverCount = handedOver ? handover?.count ?? 0 : 0;
    const extraPassCount = handedOver
      ? Math.max(0, approvedPassCount - handedOverCount)
      : 0;
    return {
      userId: cr.userId,
      fullName: cr.fullName,
      role: cr.role,
      classLabel: cr.classLabel,
      approvedPassCount,
      approvedRegistrationIds: approvedIdsForCr,
      zipDownloadedAt: crZipDownloadedAt.get(cr.userId) ?? null,
      handedOver,
      handedOverAt: handover?.at ?? null,
      handedOverByName: handover?.byName ?? null,
      handedOverCount,
      needsExtraPasses: handedOver && extraPassCount > 0,
      extraPassCount,
    };
  });

  const allTransfersList = crTransfers ?? [];
  const receiptPathsToSign = Array.from(
    new Set(
      allTransfersList
        .flatMap((t) => [t.receipt_path, t.admin_receipt_path])
        .filter((p): p is string => Boolean(p))
    )
  );
  const signedReceiptMap = new Map<string, string>();
  if (receiptPathsToSign.length > 0) {
    const { data: batchSigned } = await admin.storage
      .from("receipts")
      .createSignedUrls(receiptPathsToSign, 900);
    for (const item of batchSigned ?? []) {
      if (item.path && item.signedUrl) {
        signedReceiptMap.set(item.path, item.signedUrl);
      }
    }
  }

  const transfers: AdminCrTransferItem[] = allTransfersList.map((t) => {
    const parsedNotes = parseTransferNotes(t.notes);
    const taggedSet = new Set(parsedNotes.studentCodes);
    return {
      id: t.id,
      crStaffId: t.cr_staff_id,
      crName: staffMap.get(t.cr_staff_id) ?? t.cr_staff_id,
      amount: t.amount,
      transferMethod: resolveEffectivePayMethod(t.transfer_method, t.notes),
      trxId: t.trx_id,
      notes: t.notes,
      isOwnFee: parsedNotes.isOwnFee,
      status: t.status,
      adminNotes: t.admin_notes,
      createdAt: t.created_at,
      receiptUrl: t.receipt_path ? signedReceiptMap.get(t.receipt_path) ?? null : null,
      adminReceiptUrl: t.admin_receipt_path
        ? signedReceiptMap.get(t.admin_receipt_path) ?? null
        : null,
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
  });

  return (
    <CashHandoverClient
      rows={rows}
      recentHandovers={recentHandovers}
      transfers={transfers}
      initialDueCooldowns={initialDueCooldowns}
      initialCrPassesEnabled={settings?.cr_passes_enabled ?? false}
      isSuperAdmin={profile.role === "super_admin"}
      initialPassesHandoverRows={passesHandoverRows}
      initialGlobalZipDownloadedAt={globalZipDownloadedAt}
      initialDownloadedPassIds={Array.from(downloadState.downloadedSet)}
    />
  );
}
