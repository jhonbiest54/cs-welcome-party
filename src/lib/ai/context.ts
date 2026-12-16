import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getRecurringQuestionPatterns } from "@/lib/admin/ai-chat-archive";
import { calculateOutflowsAndNet } from "@/lib/admin/expenses";
import {
  getCrOwnFeeStates,
  CR_OWN_FEE_TAG,
  type CrOwnFeeState,
} from "@/lib/cr/own-fee";
import {
  parseTransferNotes,
  resolveEffectivePayMethod,
} from "@/lib/format/transfer-notes";
import {
  buildPublicOnlinePaymentNotice,
  getOnlinePaymentConfig,
  mergeEffectivePaymentAccounts,
} from "@/lib/settings/payment-config";
import {
  formatDisplayAuthor,
  listActiveAnnouncements,
  type AnnouncementItem,
} from "@/lib/notifications/service";
import type {
  AdminAiContextSnapshot,
  CrAiContextSnapshot,
  ScopedAiSnapshot,
} from "@/lib/ai/types";
import type { Database, ProgramType, StaffRole } from "@/types/database";

export interface AiContextUserProfile {
  user_id: string;
  full_name: string;
  role: StaffRole;
  assigned_program?: ProgramType | null;
  assigned_semester?: number | null;
  assigned_section?: "A" | "B" | "C" | null;
  own_registration_id?: string | null;
}

export interface RecipientCrDraftContext {
  userId: string;
  fullName: string;
  role: "cr" | "gr";
  classLabel: string;
  collectedPkr: number;
  handedOverPkr: number;
  outstandingPkr: number;
  pendingTransfersCount: number;
}

export interface AiContextDeps {
  supabase?: SupabaseClient<Database>;
  now?: () => number;
  getCrOwnFeeStates?: (crUserIds: string[]) => Promise<Record<string, CrOwnFeeState>>;
  listActiveAnnouncements?: (viewerUserId?: string) => Promise<AnnouncementItem[]>;
}

function formatClassLabel(
  program: string | null | undefined,
  semester: number | null | undefined,
  section: string | null | undefined
): string {
  const prog = (program ?? "").toUpperCase();
  const sem = semester ?? "";
  const sec = section ?? "";
  if (!prog && !sem && !sec) return "Unassigned";
  return `${prog} Sem ${sem} (${sec})`.trim();
}

export function getPktStartOfDayMs(nowMs: number): number {
  const pktDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(nowMs));
  return Date.parse(`${pktDate}T00:00:00+05:00`);
}

async function resolveOwnFeeStates(
  crUserIds: string[],
  deps: AiContextDeps
): Promise<Record<string, CrOwnFeeState>> {
  if (deps.getCrOwnFeeStates) {
    return deps.getCrOwnFeeStates(crUserIds);
  }
  if (!deps.supabase) {
    return getCrOwnFeeStates(crUserIds);
  }

  const result: Record<string, CrOwnFeeState> = {};
  if (crUserIds.length === 0) return result;

  const uniqueIds = Array.from(new Set(crUserIds));
  for (const id of uniqueIds) {
    result[id] = { status: "due", ownRegistrationId: null };
  }

  const [{ data: profiles }, { data: transfers }] = await Promise.all([
    deps.supabase
      .from("staff_profiles")
      .select("user_id, own_registration_id")
      .in("user_id", uniqueIds),
    deps.supabase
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
    const { data: ownRegs } = await deps.supabase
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
    if (!t.notes?.includes(CR_OWN_FEE_TAG)) continue;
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

async function resolveAnnouncements(
  viewerUserId: string,
  deps: AiContextDeps
): Promise<AnnouncementItem[]> {
  if (deps.listActiveAnnouncements) {
    return deps.listActiveAnnouncements(viewerUserId);
  }
  if (!deps.supabase) {
    return listActiveAnnouncements(viewerUserId);
  }

  const [{ data: createdRows }, { data: deletedRows }, { data: ackRows }] =
    await Promise.all([
      deps.supabase
        .from("audit_log")
        .select("target_id, at, meta, staff_id")
        .eq("action", "CR_ANNOUNCEMENT")
        .order("at", { ascending: false })
        .limit(80),
      deps.supabase
        .from("audit_log")
        .select("target_id")
        .eq("action", "CR_ANNOUNCEMENT_DELETED")
        .limit(200),
      deps.supabase
        .from("audit_log")
        .select("target_id, staff_id")
        .eq("action", "CR_ANNOUNCEMENT_ACK")
        .eq("staff_id", viewerUserId)
        .limit(200),
    ]);

  const deletedIds = new Set(
    (deletedRows ?? [])
      .map((r) => r.target_id)
      .filter((id): id is string => Boolean(id))
  );
  const ackIds = new Set(
    (ackRows ?? [])
      .map((r) => r.target_id)
      .filter((id): id is string => Boolean(id))
  );

  const items: AnnouncementItem[] = [];
  for (const row of createdRows ?? []) {
    if (!row.target_id || deletedIds.has(row.target_id)) continue;
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    items.push({
      id: row.target_id,
      title: typeof meta.title === "string" ? meta.title : "Announcement",
      message: typeof meta.message === "string" ? meta.message : "",
      priority: meta.priority === "urgent" ? "urgent" : "normal",
      createdAt: row.at,
      createdByName: formatDisplayAuthor(
        typeof meta.createdByName === "string" ? meta.createdByName : ""
      ),
      acknowledged: ackIds.has(row.target_id),
    });
  }
  return items;
}

async function buildCrContext(
  profile: AiContextUserProfile,
  supabase: SupabaseClient<Database>,
  deps: AiContextDeps
): Promise<CrAiContextSnapshot> {
  const nowFn = deps.now ?? (() => Date.now());
  const nowIso = new Date(nowFn()).toISOString();

  const [
    { data: regs },
    { data: transfers },
    { data: settings },
    ownFeeMap,
    announcements,
    { data: directMessageRows },
    { data: paymentAccountRows },
    commonTopics,
    onlinePaymentConfig,
  ] = await Promise.all([
    supabase
      .from("registrations")
      .select("id, reg_id, full_name, pay_method, amount, status, created_at")
      .eq("collected_by_staff_id", profile.user_id)
      .order("created_at", { ascending: false }),
    supabase
      .from("cr_transfers")
      .select("id, amount, transfer_method, trx_id, notes, status, admin_notes, created_at")
      .eq("cr_staff_id", profile.user_id)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("event_settings")
      .select(
        "event_title, fee_amount, registration_open, cash_submissions_open, cr_passes_enabled, admin_contact_phone"
      )
      .eq("id", 1)
      .maybeSingle(),
    resolveOwnFeeStates([profile.user_id], deps),
    resolveAnnouncements(profile.user_id, deps),
    supabase
      .from("audit_log")
      .select("at, meta")
      .eq("action", "CR_DIRECT_MESSAGE")
      .eq("target_id", profile.user_id)
      .order("at", { ascending: false })
      .limit(15),
    supabase
      .from("payment_accounts")
      .select("id, method, label, account_title, account_number, bank_name, iban, instructions, sort_order")
      .eq("active", true)
      .order("sort_order", { ascending: true }),
    getRecurringQuestionPatterns(supabase),
    getOnlinePaymentConfig(),
  ]);

  const regList = regs ?? [];
  const transferList = transfers ?? [];

  const nonRejected = regList.filter((r) => r.status !== "rejected");
  const paidVerifiedCount = nonRejected.filter((r) => r.status === "approved").length;
  const resubmitFlaggedCount = nonRejected.filter((r) => r.status === "resubmit").length;
  const unpaidRegs = nonRejected.filter((r) => r.status !== "approved");
  const rejectedCount = regList.length - nonRejected.length;

  const totalCollectedPkr = nonRejected.reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const onlineCollectedPkr = nonRejected
    .filter((r) => r.pay_method !== "cash")
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const cashCollectedPkr = nonRejected
    .filter((r) => r.pay_method === "cash")
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const approvedPkr = nonRejected
    .filter((r) => r.status === "approved")
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);

  const pendingTransfersPkr = transferList
    .filter((t) => t.status === "pending")
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const approvedTransfersPkr = transferList
    .filter((t) => t.status === "approved")
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const settledCashPkr = transferList
    .filter((t) => t.status === "approved" && t.transfer_method === "cash")
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const settledOnlinePkr = transferList
    .filter((t) => t.status === "approved" && t.transfer_method !== "cash")
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);

  const settledOrPendingPkr = Math.max(
    pendingTransfersPkr + approvedTransfersPkr,
    approvedPkr
  );
  const remainingDuePkr = Math.max(0, totalCollectedPkr - settledOrPendingPkr);

  const pendingTransferRegIds = new Set<string>();
  for (const t of transferList) {
    if (t.status !== "pending") continue;
    const parsed = parseTransferNotes(t.notes);
    for (const code of parsed.studentCodes) {
      pendingTransferRegIds.add(code);
    }
  }

  const ownFeeState = ownFeeMap[profile.user_id]?.status ?? "due";

  return {
    scope: "cr_gr",
    generatedAtIso: nowIso,
    staff: {
      userId: profile.user_id,
      fullName: profile.full_name,
      role: profile.role === "gr" ? "gr" : "cr",
      program: (profile.assigned_program ?? "bscs").toUpperCase(),
      semester: profile.assigned_semester ?? 1,
      section: profile.assigned_section ?? "A",
      ownFeeStatus: ownFeeState,
      ownFeeAmountPkr: settings?.fee_amount ?? 2000,
    },
    event: {
      eventTitle: settings?.event_title ?? "CS Welcome & Farewell Party 2026",
      feeAmountPkr: settings?.fee_amount ?? 2000,
      cashSubmissionsOpen:
        (settings?.registration_open ?? true) &&
        (settings?.cash_submissions_open ?? true),
      crPassesEnabled: Boolean(settings?.cr_passes_enabled),
      adminContactPhone: settings?.admin_contact_phone ?? "03341043109",
    },
    summary: {
      totalStudents: nonRejected.length,
      paidVerifiedCount,
      pendingUnpaidCount: unpaidRegs.length,
      resubmitFlaggedCount,
      rejectedCount,
      totalCollectedPkr,
      onlineCollectedPkr,
      cashCollectedPkr,
      approvedPkr,
      pendingTransfersPkr,
      approvedTransfersPkr,
      settledCashPkr,
      settledOnlinePkr,
      remainingDuePkr,
    },
    dashboardActions: {
      canRegisterStudents:
        (settings?.registration_open ?? true) &&
        (settings?.cash_submissions_open ?? true),
      canSubmitSettlement: remainingDuePkr > 0,
      canPayOwnFee: ownFeeState === "due",
      passesAvailable: Boolean(settings?.cr_passes_enabled),
    },
    unpaidStudents: unpaidRegs.slice(0, 50).map((r) => ({
      regId: r.reg_id,
      fullName: r.full_name,
      amountPkr: Number(r.amount || 0),
      status: r.status,
      inPendingTransfer: pendingTransferRegIds.has(r.reg_id),
      createdAt: r.created_at,
    })),
    recentTransfers: transferList.slice(0, 20).map((t) => ({
      id: t.id,
      amountPkr: Number(t.amount || 0),
      method: resolveEffectivePayMethod(t.transfer_method, t.notes),
      trxId: t.trx_id,
      status: t.status,
      adminNotes: t.admin_notes,
      createdAt: t.created_at,
    })),
    latestAnnouncements: (announcements ?? []).slice(0, 10).map((a) => ({
      id: a.id,
      title: a.title,
      message: a.message,
      priority: a.priority,
      createdAt: a.createdAt,
      acknowledged: Boolean(a.acknowledged),
    })),
    directMessages: (directMessageRows ?? []).map((row) => {
      const meta = (row.meta as Record<string, unknown> | null) ?? {};
      const title =
        typeof meta.title === "string" && meta.title.trim()
          ? meta.title.trim()
          : "Direct Notice from Admin";
      const body = typeof meta.message === "string" ? meta.message : "";
      return {
        title,
        body,
        priority: meta.priority === "urgent" ? "urgent" : "normal",
        createdAt: row.at,
      };
    }),
    paymentAccounts: mergeEffectivePaymentAccounts(
      paymentAccountRows ?? [],
      onlinePaymentConfig
    ).map((acc) => ({
      method: acc.method,
      label: acc.label,
      accountTitle: acc.account_title,
      accountNumber: acc.account_number,
      bankName: acc.bank_name ?? null,
      iban: acc.iban ?? null,
      instructions: acc.instructions ?? null,
    })),
    onlinePaymentNotice: buildPublicOnlinePaymentNotice(onlinePaymentConfig),
    ...(commonTopics.length > 0 ? { commonTopics } : {}),
  };
}

async function buildAdminContext(
  profile: AiContextUserProfile,
  supabase: SupabaseClient<Database>,
  deps: AiContextDeps
): Promise<AdminAiContextSnapshot> {
  const nowFn = deps.now ?? (() => Date.now());
  const nowMs = nowFn();
  const nowIso = new Date(nowMs).toISOString();
  const pktStartOfDayMs = getPktStartOfDayMs(nowMs);

  const [
    { data: registrations },
    { data: transfers },
    { data: handovers },
    { data: crStaff },
    { data: settings },
  ] = await Promise.all([
    supabase
      .from("registrations")
      .select(
        "id, reg_id, full_name, program, semester, section, pay_method, collected_by_staff_id, amount, status, duplicate_warning, created_at"
      )
      .order("created_at", { ascending: false }),
    supabase
      .from("cr_transfers")
      .select("id, cr_staff_id, amount, transfer_method, trx_id, receipt_path, notes, status, created_at")
      .order("created_at", { ascending: false }),
    supabase.from("cash_handovers").select("amount"),
    supabase
      .from("staff_profiles")
      .select(
        "user_id, full_name, role, assigned_program, assigned_semester, assigned_section, onboarding_status, active"
      )
      .in("role", ["cr", "gr"]),
    supabase
      .from("event_settings")
      .select(
        "event_title, fee_amount, registration_open, cash_submissions_open, cr_passes_enabled"
      )
      .eq("id", 1)
      .maybeSingle(),
  ]);

  const regList = registrations ?? [];
  const transferList = transfers ?? [];
  const handoverList = handovers ?? [];
  const crList = crStaff ?? [];

  const ownFeeStates = await resolveOwnFeeStates(
    crList.map((c) => c.user_id),
    deps
  );

  let expenseRows: Array<{
    category: Database["public"]["Tables"]["party_expenses"]["Row"]["category"];
    custom_category_label: string | null;
    amount: number;
    pay_source: "cash" | "online";
    status: "planned" | "paid" | "reimbursed";
  }> = [];
  try {
    const expRes = await supabase
      .from("party_expenses")
      .select("category, custom_category_label, amount, pay_source, status");
    expenseRows = expRes.data ?? [];
  } catch {
    expenseRows = [];
  }

  const nonRejected = regList.filter((r) => r.status !== "rejected");
  const approvedRegistrations = regList.filter((r) => r.status === "approved").length;
  const pendingRegistrations = regList.filter((r) => r.status === "pending").length;
  const resubmitRegistrations = regList.filter((r) => r.status === "resubmit").length;
  const rejectedRegistrations = regList.filter((r) => r.status === "rejected").length;

  const studentOnlineCollectedPkr = nonRejected
    .filter((r) => r.pay_method !== "cash")
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);

  const cashRegs = nonRejected.filter((r) => r.pay_method === "cash");
  const cashCollectedPkr = cashRegs.reduce((sum, r) => sum + Number(r.amount || 0), 0);
  const cashApprovedTotalPkr = cashRegs
    .filter((r) => r.status === "approved")
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);

  const crOnlineSettled = transferList
    .filter((t) => t.status === "approved" && t.transfer_method !== "cash")
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const crCashHandoversOnly = transferList
    .filter((t) => t.status === "approved" && t.transfer_method === "cash")
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const totalCrSettledAll = Math.max(
    handoverList.reduce((sum, h) => sum + Number(h.amount || 0), 0),
    crCashHandoversOnly + crOnlineSettled,
    cashApprovedTotalPkr
  );
  const physicalCashHandedOverPkr = Math.max(0, totalCrSettledAll - crOnlineSettled);
  const onlineCollectedPkr = studentOnlineCollectedPkr + crOnlineSettled;
  const cashHandedOverPkr = physicalCashHandedOverPkr;
  const cashOutstandingPkr = Math.max(0, cashCollectedPkr - totalCrSettledAll);

  let todaySubmissionsCount = 0;
  let todayCollectedPkr = 0;
  let todayCashPkr = 0;
  let todayOnlinePkr = 0;
  for (const r of nonRejected) {
    const createdMs = Date.parse(r.created_at);
    if (Number.isFinite(createdMs) && createdMs >= pktStartOfDayMs) {
      const amt = Number(r.amount || 0);
      todaySubmissionsCount += 1;
      todayCollectedPkr += amt;
      if (r.pay_method === "cash") {
        todayCashPkr += amt;
      } else {
        todayOnlinePkr += amt;
      }
    }
  }

  let todayCrTransfersCount = 0;
  let todayCrTransfersPkr = 0;
  for (const t of transferList) {
    if (t.status !== "approved") continue;
    const createdMs = Date.parse(t.created_at);
    if (Number.isFinite(createdMs) && createdMs >= pktStartOfDayMs) {
      const amt = Number(t.amount || 0);
      todayCrTransfersCount += 1;
      todayCrTransfersPkr += amt;
      if (t.transfer_method !== "cash") {
        todayOnlinePkr += amt;
      }
    }
  }

  const pendingTransfers = transferList.filter((t) => t.status === "pending");
  const pendingTransfersCount = pendingTransfers.length;
  const pendingTransfersTotalPkr = pendingTransfers.reduce(
    (sum, t) => sum + Number(t.amount || 0),
    0
  );

  const pendingCrOnboardingCount = crList.filter(
    (c) =>
      c.onboarding_status === "pending_approval" ||
      c.onboarding_status === "fee_submitted"
  ).length;

  const duplicateWarningCount = nonRejected.filter(
    (r) => Boolean(r.duplicate_warning)
  ).length;

  const staffNameMap = new Map(crList.map((c) => [c.user_id, c.full_name]));

  const crPendingDuesRanking = crList
    .filter((cr) => cr.active !== false)
    .map((cr) => {
      const crAllRegs = regList.filter((r) => r.collected_by_staff_id === cr.user_id);
      const crCashNonRejected = cashRegs.filter(
        (r) => r.collected_by_staff_id === cr.user_id
      );
      const collectedPkr = crCashNonRejected.reduce(
        (sum, r) => sum + Number(r.amount || 0),
        0
      );
      const approvedCrTransfers = transferList.filter(
        (t) => t.cr_staff_id === cr.user_id && t.status === "approved"
      );
      const settledCashPkr = approvedCrTransfers
        .filter((t) => t.transfer_method === "cash")
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);
      const settledOnlinePkr = approvedCrTransfers
        .filter((t) => t.transfer_method !== "cash")
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);
      const handedOverPkr = settledCashPkr + settledOnlinePkr;
      const outstandingPkr = Math.max(0, collectedPkr - handedOverPkr);
      const crPendingCount = pendingTransfers.filter(
        (t) => t.cr_staff_id === cr.user_id
      ).length;

      return {
        userId: cr.user_id,
        fullName: cr.full_name,
        role: (cr.role === "gr" ? "gr" : "cr") as "cr" | "gr",
        classLabel: formatClassLabel(
          cr.assigned_program,
          cr.assigned_semester,
          cr.assigned_section
        ),
        totalStudents: crCashNonRejected.length,
        approvedCount: crAllRegs.filter((r) => r.status === "approved").length,
        pendingCount: crAllRegs.filter((r) => r.status === "pending").length,
        resubmitCount: crAllRegs.filter((r) => r.status === "resubmit").length,
        rejectedCount: crAllRegs.filter((r) => r.status === "rejected").length,
        collectedPkr,
        settledCashPkr,
        settledOnlinePkr,
        handedOverPkr,
        outstandingPkr,
        pendingTransfersCount: crPendingCount,
        ownFeeStatus: ownFeeStates[cr.user_id]?.status ?? "due",
      };
    })
    .sort(
      (a, b) =>
        b.outstandingPkr - a.outstandingPkr ||
        b.pendingTransfersCount - a.pendingTransfersCount ||
        b.collectedPkr - a.collectedPkr ||
        a.fullName.localeCompare(b.fullName)
    );

  const longestWaitingSettlements = [...pendingTransfers]
    .sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    )
    .slice(0, 15)
    .map((t) => {
      const createdMs = Date.parse(t.created_at);
      const waitingHours = Number.isFinite(createdMs)
        ? Math.max(0, Math.round(((nowMs - createdMs) / 3_600_000) * 10) / 10)
        : 0;
      const issueMatch = t.notes?.match(/\[Slip Issue:\s*([^\]]+)\]/i);
      const receiptIssueFlag = issueMatch?.[1]?.trim() || null;
      return {
        transferId: t.id,
        crName: staffNameMap.get(t.cr_staff_id) ?? t.cr_staff_id,
        amountPkr: Number(t.amount || 0),
        method: resolveEffectivePayMethod(t.transfer_method, t.notes),
        trxId: t.trx_id,
        hasReceipt: Boolean(t.receipt_path),
        createdAt: t.created_at,
        waitingHours,
        ...(receiptIssueFlag ? { receiptIssueFlag } : {}),
      };
    });

  const recentSubmissions = regList.slice(0, 10).map((r) => ({
    regId: r.reg_id,
    fullName: r.full_name,
    program: (r.program ?? "").toUpperCase(),
    semester: r.semester,
    section: r.section,
    payMethod: r.pay_method,
    amountPkr: Number(r.amount || 0),
    status: r.status,
    createdAt: r.created_at,
  }));

  const bottlenecks: string[] = [];
  if (pendingTransfersCount > 0) {
    const oldestHours = longestWaitingSettlements[0]?.waitingHours ?? 0;
    bottlenecks.push(
      `${pendingTransfersCount} pending CR settlement request(s) totaling ${pendingTransfersTotalPkr.toLocaleString()} PKR (oldest waiting ${oldestHours}h).`
    );
  }
  if (pendingRegistrations > 0) {
    bottlenecks.push(
      `${pendingRegistrations} registration(s) awaiting review (+${resubmitRegistrations} resubmit requested).`
    );
  }
  if (cashOutstandingPkr > 0) {
    const topDebtor = crPendingDuesRanking[0];
    if (topDebtor && topDebtor.outstandingPkr > 0) {
      bottlenecks.push(
        `${cashOutstandingPkr.toLocaleString()} PKR total CR cash outstanding; highest is ${topDebtor.fullName} (${topDebtor.classLabel}) at ${topDebtor.outstandingPkr.toLocaleString()} PKR.`
      );
    } else {
      bottlenecks.push(
        `${cashOutstandingPkr.toLocaleString()} PKR total CR cash outstanding.`
      );
    }
  }
  if (pendingCrOnboardingCount > 0) {
    bottlenecks.push(
      `${pendingCrOnboardingCount} CR/GR onboarding application(s) awaiting approval or fee verification.`
    );
  }
  if (duplicateWarningCount > 0) {
    bottlenecks.push(
      `${duplicateWarningCount} active registration(s) flagged with duplicate warnings.`
    );
  }

  const financeOutflows = calculateOutflowsAndNet({
    onlineCollectedTotal: onlineCollectedPkr,
    physicalCashHandedOver: physicalCashHandedOverPkr,
    crCashCollectedTotal: cashCollectedPkr,
    totalCrSettled: totalCrSettledAll,
    cashOutstanding: cashOutstandingPkr,
    expenses: expenseRows,
  });

  const activeCrGrList = crList.filter((c) => c.active !== false);
  const crCount = activeCrGrList.filter((c) => c.role === "cr").length;
  const grCount = activeCrGrList.filter((c) => c.role === "gr").length;

  return {
    scope: "admin",
    generatedAtIso: nowIso,
    staff: {
      userId: profile.user_id,
      fullName: profile.full_name,
      role: profile.role === "super_admin" ? "super_admin" : "admin",
    },
    event: {
      eventTitle: settings?.event_title ?? "CS Welcome & Farewell Party 2026",
      feeAmountPkr: settings?.fee_amount ?? 2000,
      registrationOpen: settings?.registration_open ?? true,
      cashSubmissionsOpen: settings?.cash_submissions_open ?? true,
      crPassesEnabled: Boolean(settings?.cr_passes_enabled),
    },
    overall: {
      totalActiveRegistrations: nonRejected.length,
      approvedRegistrations,
      pendingRegistrations,
      resubmitRegistrations,
      rejectedRegistrations,
      onlineCollectedPkr,
      studentOnlineCollectedPkr,
      crOnlineSettledPkr: crOnlineSettled,
      cashCollectedPkr,
      cashHandedOverPkr,
      physicalCashHandedOverPkr,
      totalCrSettledPkr: totalCrSettledAll,
      cashOutstandingPkr,
      todaySubmissionsCount,
      todayCollectedPkr,
      todayCashPkr,
      todayOnlinePkr,
      todayCrTransfersCount,
      todayCrTransfersPkr,
      pendingTransfersCount,
      pendingTransfersTotalPkr,
      pendingCrOnboardingCount,
      duplicateWarningCount,
      totalCrGrCount: activeCrGrList.length,
      crCount,
      grCount,
    },
    crPendingDuesRanking,
    longestWaitingSettlements,
    recentSubmissions,
    expensesSummary: {
      totalPaidExpensesPkr: financeOutflows.totalPaidExpenses,
      cashPaidExpensesPkr: financeOutflows.cashPaidExpenses,
      onlinePaidExpensesPkr: financeOutflows.onlinePaidExpenses,
      plannedExpensesPkr: financeOutflows.plannedExpenses,
      netCashInHandPkr: financeOutflows.netCashInHand,
      netOnlineBalancePkr: financeOutflows.netOnlineBalance,
      netSurplusDeficitPkr: financeOutflows.netSurplusDeficit,
      topCategories: financeOutflows.topCategories.slice(0, 6).map((c) => ({
        label: c.label,
        paidPkr: c.paidAmount,
        plannedPkr: c.plannedAmount,
      })),
    },
    bottlenecks,
  };
}

export async function buildAiContextForUser(
  profile: AiContextUserProfile,
  deps: AiContextDeps = {}
): Promise<ScopedAiSnapshot> {
  const supabase = deps.supabase ?? createSupabaseAdminClient();

  if (profile.role === "cr" || profile.role === "gr") {
    return buildCrContext(profile, supabase, deps);
  }

  if (profile.role === "admin" || profile.role === "super_admin") {
    return buildAdminContext(profile, supabase, deps);
  }

  throw new Error(`Unsupported staff role for AI context: ${profile.role}`);
}

export async function getRecipientCrDraftContext(
  crStaffId: string,
  deps: Pick<AiContextDeps, "supabase"> = {}
): Promise<RecipientCrDraftContext | null> {
  const supabase = deps.supabase ?? createSupabaseAdminClient();

  const { data: crProfile } = await supabase
    .from("staff_profiles")
    .select(
      "user_id, full_name, role, assigned_program, assigned_semester, assigned_section"
    )
    .eq("user_id", crStaffId)
    .in("role", ["cr", "gr"])
    .maybeSingle();

  if (!crProfile) {
    return null;
  }

  const [{ data: cashRegs }, { data: crTransfers }] = await Promise.all([
    supabase
      .from("registrations")
      .select("amount, status")
      .eq("collected_by_staff_id", crStaffId)
      .eq("pay_method", "cash")
      .neq("status", "rejected"),
    supabase
      .from("cr_transfers")
      .select("amount, status")
      .eq("cr_staff_id", crStaffId)
      .in("status", ["pending", "approved"]),
  ]);

  const collectedPkr = (cashRegs ?? []).reduce(
    (sum, r) => sum + Number(r.amount || 0),
    0
  );
  const handedOverPkr = (crTransfers ?? [])
    .filter((t) => t.status === "approved")
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const pendingTransfersCount = (crTransfers ?? []).filter(
    (t) => t.status === "pending"
  ).length;
  const outstandingPkr = Math.max(0, collectedPkr - handedOverPkr);

  return {
    userId: crProfile.user_id,
    fullName: crProfile.full_name,
    role: crProfile.role === "gr" ? "gr" : "cr",
    classLabel: formatClassLabel(
      crProfile.assigned_program,
      crProfile.assigned_semester,
      crProfile.assigned_section
    ),
    collectedPkr,
    handedOverPkr,
    outstandingPkr,
    pendingTransfersCount,
  };
}
