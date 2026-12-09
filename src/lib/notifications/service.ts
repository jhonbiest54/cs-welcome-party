import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { DUE_NOTIFY_COOLDOWN_MS } from "@/lib/notifications/cooldown";
import {
  AUDIT_PAYMENT_CONFIRMED,
  AUDIT_PAYMENT_DELAY,
  processOverduePendingPaymentNotifications,
} from "@/lib/notifications/payment-reminders";
import { stripRoleFromName } from "@/lib/format/author";
import type { StaffRole } from "@/types/database";

export interface AnnouncementViewItem {
  staffId: string;
  fullName: string;
  classLabel: string;
  seenAt: string;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  message: string;
  priority: "normal" | "urgent";
  createdAt: string;
  createdByName: string;
  pinned?: boolean;
  globalPinned?: boolean;
  acknowledged?: boolean;
  ackCount?: number;
  views?: AnnouncementViewItem[];
}

export interface AppNotificationItem {
  id: string;
  kind: "announcement" | "direct" | "transfer" | "own_fee" | "registration" | "application";
  title: string;
  body: string;
  authorName?: string;
  createdAt: string;
  read: boolean;
  seenAt?: string;
  pinned?: boolean;
  priority?: "normal" | "urgent";
  href?: string;
}

const ANNOUNCEMENT_CREATE = "CR_ANNOUNCEMENT";
const ANNOUNCEMENT_DELETE = "CR_ANNOUNCEMENT_DELETED";
const ANNOUNCEMENT_SEEN = "CR_ANNOUNCEMENT_SEEN";
const ANNOUNCEMENT_ACK = "CR_ANNOUNCEMENT_ACK";
const ANNOUNCEMENT_PIN_GLOBAL = "CR_ANNOUNCEMENT_PINNED";
const ANNOUNCEMENT_PIN_USER = "CR_NOTIFICATION_PIN";

/**
 * Strips role suffixes like `(Super Admin)` or `(Admin)` from display names
 * so announcements cleanly attribute the author (e.g. `Zaid Ali`).
 */
export function formatDisplayAuthor(raw: string | null | undefined): string {
  return stripRoleFromName(raw, "Administration");
}

export async function listActiveAnnouncements(
  viewerUserId?: string
): Promise<AnnouncementItem[]> {
  const admin = createSupabaseAdminClient();
  const [
    { data: createdRows },
    { data: deletedRows },
    { data: ackRows },
    { data: globalPinRows },
    { data: userPinRows },
  ] = await Promise.all([
    admin
      .from("audit_log")
      .select("target_id, at, meta, staff_id")
      .eq("action", ANNOUNCEMENT_CREATE)
      .order("at", { ascending: false })
      .limit(80),
    admin
      .from("audit_log")
      .select("target_id")
      .eq("action", ANNOUNCEMENT_DELETE)
      .limit(200),
    admin
      .from("audit_log")
      .select("target_id, staff_id, at, action")
      .in("action", [ANNOUNCEMENT_SEEN, ANNOUNCEMENT_ACK])
      .order("at", { ascending: true })
      .limit(1500),
    admin
      .from("audit_log")
      .select("target_id, meta, at")
      .eq("action", ANNOUNCEMENT_PIN_GLOBAL)
      .order("at", { ascending: false })
      .limit(300),
    viewerUserId
      ? admin
          .from("audit_log")
          .select("target_id, meta, at")
          .eq("action", ANNOUNCEMENT_PIN_USER)
          .eq("staff_id", viewerUserId)
          .order("at", { ascending: false })
          .limit(200)
      : Promise.resolve({ data: [] }),
  ]);

  const deletedIds = new Set(
    (deletedRows ?? [])
      .map((d) => d.target_id)
      .filter((id): id is string => Boolean(id))
  );

  const ackStaffIds = Array.from(
    new Set([
      ...(ackRows ?? [])
        .map((r) => r.staff_id)
        .filter((id): id is string => Boolean(id)),
      ...(createdRows ?? [])
        .map((r) => r.staff_id)
        .filter((id): id is string => Boolean(id)),
    ])
  );

  const staffMetaMap = new Map<string, { fullName: string; classLabel: string }>();
  if (ackStaffIds.length > 0) {
    const { data: staffRows } = await admin
      .from("staff_profiles")
      .select("user_id, full_name, assigned_program, assigned_semester, assigned_section")
      .in("user_id", ackStaffIds);
    for (const s of staffRows ?? []) {
      const prog = (s.assigned_program ?? "").toUpperCase();
      const sem = s.assigned_semester ?? "";
      const sec = s.assigned_section ?? "";
      staffMetaMap.set(s.user_id, {
        fullName: s.full_name,
        classLabel: prog ? `${prog} · Sem ${sem} (${sec})` : "Staff",
      });
    }
  }

  const seenMap = new Map<string, Map<string, string>>();
  const ackMap = new Map<string, Set<string>>();
  for (const row of ackRows ?? []) {
    if (!row.target_id || !row.staff_id) continue;
    let sMap = seenMap.get(row.target_id);
    if (!sMap) {
      sMap = new Map<string, string>();
      seenMap.set(row.target_id, sMap);
    }
    if (!sMap.has(row.staff_id)) {
      sMap.set(row.staff_id, row.at);
    }

    if (row.action === ANNOUNCEMENT_ACK) {
      let aSet = ackMap.get(row.target_id);
      if (!aSet) {
        aSet = new Set<string>();
        ackMap.set(row.target_id, aSet);
      }
      aSet.add(row.staff_id);
    }
  }

  const globalPinMap = new Map<string, boolean>();
  for (const row of globalPinRows ?? []) {
    if (!row.target_id || globalPinMap.has(row.target_id)) continue;
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    globalPinMap.set(row.target_id, Boolean(meta.pinned));
  }

  const userPinMap = new Map<string, boolean>();
  for (const row of userPinRows ?? []) {
    if (!row.target_id || userPinMap.has(row.target_id)) continue;
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    userPinMap.set(row.target_id, Boolean(meta.pinned));
  }

  const items: AnnouncementItem[] = [];
  for (const row of createdRows ?? []) {
    if (!row.target_id || deletedIds.has(row.target_id)) continue;
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    const title = typeof meta.title === "string" ? meta.title : "Announcement";
    const message = typeof meta.message === "string" ? meta.message : "";
    const priority = meta.priority === "urgent" ? "urgent" : "normal";
    const senderProfileName = row.staff_id
      ? staffMetaMap.get(row.staff_id)?.fullName
      : undefined;
    const rawAuthor =
      typeof meta.createdByName === "string" && meta.createdByName.trim()
        ? meta.createdByName
        : senderProfileName ?? "Administration";
    const createdByName = formatDisplayAuthor(rawAuthor);
    const seenUsers = seenMap.get(row.target_id);
    const ackUsers = ackMap.get(row.target_id);
    const views: AnnouncementViewItem[] = seenUsers
      ? Array.from(seenUsers.entries()).map(([sid, seenAt]) => {
          const info = staffMetaMap.get(sid);
          return {
            staffId: sid,
            fullName: info?.fullName ?? "CR / GR Member",
            classLabel: info?.classLabel ?? "",
            seenAt,
          };
        })
      : [];

    const globalPinned = globalPinMap.get(row.target_id) ?? false;
    const pinned = userPinMap.has(row.target_id)
      ? Boolean(userPinMap.get(row.target_id))
      : globalPinned;

    items.push({
      id: row.target_id,
      title,
      message,
      priority,
      createdAt: row.at,
      createdByName,
      pinned,
      globalPinned,
      acknowledged: viewerUserId ? Boolean(ackUsers?.has(viewerUserId)) : undefined,
      ackCount: views.length,
      views,
    });
  }

  items.sort(
    (a, b) =>
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return items;
}

export async function getNotificationsFeedForUser(params: {
  userId: string;
  role: StaffRole;
  lastReadAtMs?: number;
  notificationsSinceMs?: number;
  profileCreatedAtMs?: number;
}): Promise<{
  items: AppNotificationItem[];
  unreadCount: number;
  announcements: AnnouncementItem[];
}> {
  const admin = createSupabaseAdminClient();
  const isAdmin = params.role === "admin" || params.role === "super_admin";
  const lastReadMs = params.lastReadAtMs ?? 0;

  if (isAdmin) {
    // Isolate non-super admin inboxes so newly created admins only receive notifications
    // generated at or after their account creation/assignment timestamp.
    const adminSinceMs =
      params.role === "admin"
        ? Math.max(params.notificationsSinceMs ?? 0, params.profileCreatedAtMs ?? 0)
        : 0;

    let logsQuery = admin
      .from("audit_log")
      .select("id, at, action, target_id, staff_id, meta")
      .in("action", [
        "CR_TRANSFER_SUBMITTED",
        "CR_STUDENT_REGISTERED",
        "CR_APPLICATION_SUBMITTED",
        "ONLINE_REGISTRATION_SUBMITTED",
        "CR_ANNOUNCEMENT",
      ])
      .order("at", { ascending: false })
      .limit(50);

    if (adminSinceMs > 0) {
      logsQuery = logsQuery.gte("at", new Date(adminSinceMs).toISOString());
    }

    const [{ data: logs }, allAnnouncements] = await Promise.all([
      logsQuery,
      listActiveAnnouncements(params.userId),
    ]);

    const announcements =
      adminSinceMs > 0
        ? allAnnouncements.filter(
            (a) => new Date(a.createdAt).getTime() >= adminSinceMs
          )
        : allAnnouncements;
    const activeAnnMap = new Map(announcements.map((a) => [a.id, a]));

    const items: AppNotificationItem[] = [];
    const seenTransferTargets = new Set<string>();
    for (const row of logs ?? []) {
      const rowAtMs = new Date(row.at).getTime();
      if (adminSinceMs > 0 && rowAtMs < adminSinceMs) continue;
      const meta = (row.meta as Record<string, unknown> | null) ?? {};
      const read = rowAtMs <= lastReadMs;
      if (row.action === "CR_TRANSFER_SUBMITTED") {
        if (row.target_id) {
          if (seenTransferTargets.has(row.target_id)) continue;
          seenTransferTargets.add(row.target_id);
        }
        const crName = typeof meta.crName === "string" ? meta.crName : "CR/GR";
        const roleTag = meta.crRole === "gr" ? "GR" : "CR";
        const amount = typeof meta.amount === "number" ? meta.amount : 0;
        const isOwnFee = Boolean(meta.isOwnFee);
        items.push({
          id: `audit-${row.id}`,
          kind: isOwnFee ? "own_fee" : "transfer",
          title: isOwnFee
            ? `${roleTag} Own Fee Submitted · ${crName}`
            : `${roleTag} Payment Request · ${crName}`,
          body: `${crName} submitted ${amount.toLocaleString()} PKR (${String(meta.method ?? "cash").toUpperCase()}) for verification.`,
          createdAt: row.at,
          read,
          href: "/admin/cash",
        });
      } else if (row.action === "CR_STUDENT_REGISTERED") {
        const crName = typeof meta.crName === "string" ? meta.crName : "CR";
        const studentName =
          typeof meta.studentName === "string" ? meta.studentName : "Student";
        const regId = typeof meta.regId === "string" ? meta.regId : "";
        items.push({
          id: `audit-${row.id}`,
          kind: "registration",
          title: `CR Intake · ${studentName}`,
          body: `${crName} recorded ${studentName}${regId ? ` (${regId})` : ""}.`,
          createdAt: row.at,
          read,
          href: "/admin/registrations",
        });
      } else if (row.action === "CR_APPLICATION_SUBMITTED") {
        const fullName =
          typeof meta.fullName === "string" ? meta.fullName : "Applicant";
        items.push({
          id: `audit-${row.id}`,
          kind: "application",
          title: `New CR Application · ${fullName}`,
          body: `${fullName} applied for ${String(meta.program ?? "").toUpperCase()} onboarding.`,
          createdAt: row.at,
          read,
          href: "/admin/staff",
        });
      } else if (row.action === "ONLINE_REGISTRATION_SUBMITTED") {
        const fullName =
          typeof meta.fullName === "string" ? meta.fullName : "Student";
        items.push({
          id: `audit-${row.id}`,
          kind: "registration",
          title: `Online Registration · ${fullName}`,
          body: `${fullName} submitted online registration.`,
          createdAt: row.at,
          read,
          href: "/admin/registrations",
        });
      } else if (
        row.action === "CR_ANNOUNCEMENT" &&
        row.target_id &&
        activeAnnMap.has(row.target_id)
      ) {
        const annObj = activeAnnMap.get(row.target_id);
        const title =
          typeof meta.title === "string" ? meta.title : "Announcement";
        const message = typeof meta.message === "string" ? meta.message : "";
        items.push({
          id: `ann-${row.target_id}`,
          kind: "announcement",
          title: `Sent to CRs & GRs: ${title}`,
          body: message,
          authorName: annObj?.createdByName ?? formatDisplayAuthor(typeof meta.createdByName === "string" ? meta.createdByName : ""),
          createdAt: row.at,
          read: true,
          pinned: Boolean(annObj?.pinned),
          href: "/admin/announcements",
        });
      }
    }

    items.sort(
      (a, b) =>
        Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    const unreadCount = items.filter((i) => !i.read).length;
    return { items, unreadCount, announcements };
  }

  // Evaluate any pending online/cash submissions >= 2h old before building feed
  await processOverduePendingPaymentNotifications({ staffUserId: params.userId }).catch(
    () => undefined
  );

  // CR / GR notifications + announcements
  const [announcements, { data: crLogs }] = await Promise.all([
    listActiveAnnouncements(params.userId),
    admin
      .from("audit_log")
      .select("id, at, action, target_id, staff_id, meta")
      .in("action", [
        "CR_TRANSFER_SUBMITTED",
        "CR_TRANSFER_APPROVED",
        "CR_TRANSFER_REJECTED",
        "CR_OWN_FEE_VERIFIED",
        "CR_STUDENT_REGISTERED",
        "CR_DUE_PAYMENT_REMINDER",
        "CR_DIRECT_MESSAGE",
        "CR_DIRECT_MESSAGE_SEEN",
        AUDIT_PAYMENT_CONFIRMED,
        AUDIT_PAYMENT_DELAY,
      ])
      .order("at", { ascending: false })
      .limit(150),
  ]);

  const dmSeenAtMap = new Map<string, string>();
  for (const row of crLogs ?? []) {
    if (row.action !== "CR_DIRECT_MESSAGE_SEEN" || row.staff_id !== params.userId) {
      continue;
    }
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    const dmId =
      typeof meta.dmAuditId === "string"
        ? meta.dmAuditId
        : typeof meta.dmAuditId === "number"
          ? String(meta.dmAuditId)
          : "";
    if (dmId && !dmSeenAtMap.has(dmId)) {
      dmSeenAtMap.set(dmId, typeof meta.seenAt === "string" ? meta.seenAt : row.at);
    }
  }

  const confirmedTargets = new Set(
    (crLogs ?? [])
      .filter((r) => r.action === AUDIT_PAYMENT_CONFIRMED && r.staff_id === params.userId && r.target_id)
      .map((r) => r.target_id as string)
  );

  const items: AppNotificationItem[] = [];

  for (const ann of announcements) {
    const read =
      Boolean(ann.acknowledged) ||
      new Date(ann.createdAt).getTime() <= lastReadMs;
    items.push({
      id: `ann-${ann.id}`,
      kind: "announcement",
      title: `Announcement: ${ann.title}`,
      body: ann.message,
      authorName: ann.createdByName,
      createdAt: ann.createdAt,
      read,
      pinned: Boolean(ann.pinned),
      priority: ann.priority,
    });
  }

  for (const row of crLogs ?? []) {
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    const read = new Date(row.at).getTime() <= lastReadMs;

    if (row.action === AUDIT_PAYMENT_CONFIRMED && row.staff_id === params.userId) {
      const isOwnFee = Boolean(meta.isOwnFee);
      const subType = meta.submissionType;
      const title =
        typeof meta.title === "string" ? meta.title : "Payment Request Received";
      const body =
        typeof meta.body === "string"
          ? meta.body
          : "Your payment request has been received. Please wait while your request is being verified.";
      items.push({
        id: `audit-${row.id}`,
        kind:
          subType === "cash_entry"
            ? "registration"
            : isOwnFee
              ? "own_fee"
              : "transfer",
        title,
        body,
        createdAt: row.at,
        read,
      });
    } else if (
      row.action === AUDIT_PAYMENT_DELAY &&
      row.staff_id === params.userId
    ) {
      const isOwnFee = Boolean(meta.isOwnFee);
      const title =
        typeof meta.title === "string"
          ? meta.title
          : "Verification In Queue · Apology for Delay";
      const body =
        typeof meta.body === "string"
          ? meta.body
          : "Thank you for your patience — we apologize for the delay. Your payment verification is still in queue and will be completed shortly.";
      items.push({
        id: `audit-${row.id}`,
        kind: isOwnFee ? "own_fee" : "transfer",
        title,
        body,
        createdAt: row.at,
        read,
        priority: "urgent",
      });
    } else if (
      row.action === "CR_TRANSFER_SUBMITTED" &&
      row.staff_id === params.userId
    ) {
      if (row.target_id && confirmedTargets.has(row.target_id)) continue;
      const amount = typeof meta.amount === "number" ? meta.amount : 0;
      const isOwnFee = Boolean(meta.isOwnFee);
      items.push({
        id: `audit-${row.id}`,
        kind: isOwnFee ? "own_fee" : "transfer",
        title: isOwnFee
          ? `Own Fee Request Received (${amount.toLocaleString()} PKR)`
          : `Payment Request Received (${amount.toLocaleString()} PKR)`,
        body: `Sent via ${String(meta.method ?? "cash").toUpperCase()}. Please wait while your request is being verified.`,
        createdAt: row.at,
        read,
      });
    } else if (
      (row.action === "CR_TRANSFER_APPROVED" ||
        row.action === "CR_TRANSFER_REJECTED") &&
      meta.crStaffId === params.userId
    ) {
      const amount = typeof meta.amount === "number" ? meta.amount : 0;
      const approved = row.action === "CR_TRANSFER_APPROVED";
      items.push({
        id: `audit-${row.id}`,
        kind: "transfer",
        title: approved
          ? `Settlement Approved · ${amount.toLocaleString()} PKR`
          : `Settlement Declined · ${amount.toLocaleString()} PKR`,
        body: approved
          ? `Admin verified your ${amount.toLocaleString()} PKR payment.`
          : `Please review Admin note in Settlement History.`,
        createdAt: row.at,
        read,
      });
    } else if (
      row.action === "CR_OWN_FEE_VERIFIED" &&
      row.target_id === params.userId
    ) {
      items.push({
        id: `audit-${row.id}`,
        kind: "own_fee",
        title: "Your Own Fee Is Verified!",
        body: "Admin verified your own registration payment. Your status is now Verified.",
        createdAt: row.at,
        read,
      });
    } else if (
      row.action === "CR_DIRECT_MESSAGE" &&
      row.target_id === params.userId
    ) {
      const dmTitle =
        typeof meta.title === "string" && meta.title.trim()
          ? meta.title.trim()
          : "Direct Notice from Admin";
      const dmBody = typeof meta.message === "string" ? meta.message : "";
      const dmSender = formatDisplayAuthor(
        typeof meta.senderName === "string" ? meta.senderName : ""
      );
      const explicitSeenAt = dmSeenAtMap.get(String(row.id));
      const effectiveSeenAt =
        explicitSeenAt ??
        (read && lastReadMs > 0 ? new Date(lastReadMs).toISOString() : undefined);
      items.push({
        id: `audit-${row.id}`,
        kind: "direct",
        title: dmTitle,
        body: dmBody,
        authorName: dmSender,
        createdAt: row.at,
        read: Boolean(effectiveSeenAt) || read,
        ...(effectiveSeenAt ? { seenAt: effectiveSeenAt } : {}),
        priority: meta.priority === "urgent" ? "urgent" : "normal",
      });
    } else if (
      row.action === "CR_DUE_PAYMENT_REMINDER" &&
      row.target_id === params.userId
    ) {
      const totalDue = typeof meta.totalDue === "number" ? meta.totalDue : 0;
      const message =
        typeof meta.message === "string"
          ? meta.message
          : "Please settle your pending dues via Cash or Online Transfer ASAP.";
      items.push({
        id: `audit-${row.id}`,
        kind: "transfer",
        title:
          totalDue > 0
            ? `Payment Due Reminder · ${totalDue.toLocaleString()} PKR`
            : "Payment Due Reminder",
        body: message,
        createdAt: row.at,
        read,
        priority: "urgent",
      });
    } else if (
      row.action === "CR_STUDENT_REGISTERED" &&
      row.staff_id === params.userId
    ) {
      if (row.target_id && confirmedTargets.has(row.target_id)) continue;
      const studentName =
        typeof meta.studentName === "string" ? meta.studentName : "Student";
      const regId = typeof meta.regId === "string" ? meta.regId : "";
      items.push({
        id: `audit-${row.id}`,
        kind: "registration",
        title: `Student Added · ${studentName}`,
        body: `Reg ID ${regId} saved to your class cash desk.`,
        createdAt: row.at,
        read,
      });
    }
  }

  items.sort(
    (a, b) =>
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const unreadCount = items.filter((i) => !i.read).length;
  return { items, unreadCount, announcements };
}

/**
 * Returns a map of `crUserId -> cooldownUntilEpochMs` for any CR who received
 * a `CR_DUE_PAYMENT_REMINDER` within the active 6-hour cooldown window.
 */
export async function getDueReminderCooldowns(): Promise<
  Record<string, number>
> {
  const admin = createSupabaseAdminClient();
  const nowMs = Date.now();
  const cutoffIso = new Date(nowMs - DUE_NOTIFY_COOLDOWN_MS).toISOString();

  const { data } = await admin
    .from("audit_log")
    .select("target_id, at")
    .eq("action", "CR_DUE_PAYMENT_REMINDER")
    .gte("at", cutoffIso)
    .order("at", { ascending: false })
    .limit(500);

  const cooldowns: Record<string, number> = {};
  for (const row of data ?? []) {
    if (!row.target_id) continue;
    const untilMs = new Date(row.at).getTime() + DUE_NOTIFY_COOLDOWN_MS;
    if (untilMs > nowMs && !cooldowns[row.target_id]) {
      cooldowns[row.target_id] = untilMs;
    }
  }
  return cooldowns;
}
