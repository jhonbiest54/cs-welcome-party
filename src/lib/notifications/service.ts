import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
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
  acknowledged?: boolean;
  ackCount?: number;
  views?: AnnouncementViewItem[];
}

export interface AppNotificationItem {
  id: string;
  kind: "announcement" | "transfer" | "own_fee" | "registration" | "application";
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  priority?: "normal" | "urgent";
  href?: string;
}

const ANNOUNCEMENT_CREATE = "CR_ANNOUNCEMENT";
const ANNOUNCEMENT_DELETE = "CR_ANNOUNCEMENT_DELETED";
const ANNOUNCEMENT_ACK = "CR_ANNOUNCEMENT_ACK";

export async function listActiveAnnouncements(
  viewerUserId?: string
): Promise<AnnouncementItem[]> {
  const admin = createSupabaseAdminClient();
  const [{ data: createdRows }, { data: deletedRows }, { data: ackRows }] =
    await Promise.all([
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
        .select("target_id, staff_id, at")
        .eq("action", ANNOUNCEMENT_ACK)
        .order("at", { ascending: false })
        .limit(1000),
    ]);

  const deletedIds = new Set(
    (deletedRows ?? [])
      .map((d) => d.target_id)
      .filter((id): id is string => Boolean(id))
  );

  const ackStaffIds = Array.from(
    new Set(
      (ackRows ?? [])
        .map((r) => r.staff_id)
        .filter((id): id is string => Boolean(id))
    )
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

  const ackMap = new Map<string, Map<string, string>>();
  for (const row of ackRows ?? []) {
    if (!row.target_id || !row.staff_id) continue;
    let map = ackMap.get(row.target_id);
    if (!map) {
      map = new Map<string, string>();
      ackMap.set(row.target_id, map);
    }
    if (!map.has(row.staff_id)) {
      map.set(row.staff_id, row.at);
    }
  }

  const items: AnnouncementItem[] = [];
  for (const row of createdRows ?? []) {
    if (!row.target_id || deletedIds.has(row.target_id)) continue;
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    const title = typeof meta.title === "string" ? meta.title : "Announcement";
    const message = typeof meta.message === "string" ? meta.message : "";
    const priority = meta.priority === "urgent" ? "urgent" : "normal";
    const createdByName =
      typeof meta.createdByName === "string"
        ? meta.createdByName
        : "Administration";
    const ackUsers = ackMap.get(row.target_id);
    const views: AnnouncementViewItem[] = ackUsers
      ? Array.from(ackUsers.entries()).map(([sid, seenAt]) => {
          const info = staffMetaMap.get(sid);
          return {
            staffId: sid,
            fullName: info?.fullName ?? "CR Member",
            classLabel: info?.classLabel ?? "",
            seenAt,
          };
        })
      : [];

    items.push({
      id: row.target_id,
      title,
      message,
      priority,
      createdAt: row.at,
      createdByName,
      acknowledged: viewerUserId ? Boolean(ackUsers?.has(viewerUserId)) : undefined,
      ackCount: views.length,
      views,
    });
  }

  return items;
}

export async function getNotificationsFeedForUser(params: {
  userId: string;
  role: StaffRole;
  lastReadAtMs?: number;
}): Promise<{
  items: AppNotificationItem[];
  unreadCount: number;
  announcements: AnnouncementItem[];
}> {
  const admin = createSupabaseAdminClient();
  const isAdmin = params.role === "admin" || params.role === "super_admin";
  const lastReadMs = params.lastReadAtMs ?? 0;

  if (isAdmin) {
    const { data: logs } = await admin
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

    const announcements = await listActiveAnnouncements(params.userId);
    const activeAnnIds = new Set(announcements.map((a) => a.id));

    const items: AppNotificationItem[] = [];
    for (const row of logs ?? []) {
      const meta = (row.meta as Record<string, unknown> | null) ?? {};
      const read = new Date(row.at).getTime() <= lastReadMs;
      if (row.action === "CR_TRANSFER_SUBMITTED") {
        const crName = typeof meta.crName === "string" ? meta.crName : "CR";
        const amount = typeof meta.amount === "number" ? meta.amount : 0;
        const isOwnFee = Boolean(meta.isOwnFee);
        items.push({
          id: `audit-${row.id}`,
          kind: isOwnFee ? "own_fee" : "transfer",
          title: isOwnFee
            ? `CR Own Fee Submitted · ${crName}`
            : `CR Payment Request · ${crName}`,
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
        activeAnnIds.has(row.target_id)
      ) {
        const title =
          typeof meta.title === "string" ? meta.title : "Announcement";
        const message = typeof meta.message === "string" ? meta.message : "";
        items.push({
          id: `ann-${row.target_id}`,
          kind: "announcement",
          title: `Sent to CRs: ${title}`,
          body: message,
          createdAt: row.at,
          read: true,
          href: "/admin/announcements",
        });
      }
    }

    const unreadCount = items.filter((i) => !i.read).length;
    return { items, unreadCount, announcements };
  }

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
      ])
      .order("at", { ascending: false })
      .limit(80),
  ]);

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
      createdAt: ann.createdAt,
      read,
      priority: ann.priority,
    });
  }

  for (const row of crLogs ?? []) {
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    const read = new Date(row.at).getTime() <= lastReadMs;

    if (row.action === "CR_TRANSFER_SUBMITTED" && row.staff_id === params.userId) {
      const amount = typeof meta.amount === "number" ? meta.amount : 0;
      const isOwnFee = Boolean(meta.isOwnFee);
      items.push({
        id: `audit-${row.id}`,
        kind: isOwnFee ? "own_fee" : "transfer",
        title: isOwnFee
          ? `Own Fee Settlement Submitted (${amount.toLocaleString()} PKR)`
          : `Settlement Submitted (${amount.toLocaleString()} PKR)`,
        body: `Sent via ${String(meta.method ?? "cash").toUpperCase()} for Admin review.`,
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
        title: "Your CR Own Fee Is Verified!",
        body: "Admin verified your own registration payment. Your status is now Verified.",
        createdAt: row.at,
        read,
      });
    } else if (
      row.action === "CR_STUDENT_REGISTERED" &&
      row.staff_id === params.userId
    ) {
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
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  const unreadCount = items.filter((i) => !i.read).length;
  return { items, unreadCount, announcements };
}
