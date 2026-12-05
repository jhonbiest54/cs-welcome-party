import "server-only";
import crypto from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { writeAuditLog } from "@/lib/admin/auth";

export interface StudentAnnouncementItem {
  id: string;
  title: string;
  message: string;
  priority: "normal" | "urgent";
  createdAt: string;
  createdByName: string;
}

export interface RegistrationCampaignState {
  active: boolean;
  headline: string;
  message: string;
  deadlineText: string;
  targetLabel: string;
  ctaLabel: string;
  updatedAt: string | null;
}

export interface StudentFeedbackItem {
  id: string;
  fullName: string;
  regId: string | null;
  category: "registration" | "payment" | "pass" | "general";
  message: string;
  status: "open" | "reviewed" | "resolved";
  createdAt: string;
  updatedAt: string | null;
}

const DEFAULT_CAMPAIGN: RegistrationCampaignState = {
  active: false,
  headline: "Complete Your Registration & Fee Before Passes Open!",
  message:
    "Registrations are open for AWKUM CS Welcome & Farewell Party 2026. Submit your registration and fee early so your verification is completed on time.",
  deadlineText: "Closing Soon",
  targetLabel: "All BSCS / BSAI / BSSE / BSCYS Students",
  ctaLabel: "Register Now",
  updatedAt: null,
};

export async function listStudentAnnouncements(
  limit = 20
): Promise<StudentAnnouncementItem[]> {
  const admin = createSupabaseAdminClient();
  const [{ data: created }, { data: deleted }] = await Promise.all([
    admin
      .from("audit_log")
      .select("target_id, at, meta")
      .eq("action", "STUDENT_ANNOUNCEMENT")
      .order("at", { ascending: false })
      .limit(limit),
    admin
      .from("audit_log")
      .select("target_id")
      .eq("action", "STUDENT_ANNOUNCEMENT_DELETED")
      .limit(100),
  ]);

  const deletedIds = new Set(
    (deleted ?? [])
      .map((r) => r.target_id)
      .filter((id): id is string => Boolean(id))
  );

  const items: StudentAnnouncementItem[] = [];
  for (const row of created ?? []) {
    if (!row.target_id || deletedIds.has(row.target_id)) continue;
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    items.push({
      id: row.target_id,
      title:
        typeof meta.title === "string" && meta.title.trim()
          ? meta.title.trim()
          : "Student Notice",
      message: typeof meta.message === "string" ? meta.message : "",
      priority: meta.priority === "urgent" ? "urgent" : "normal",
      createdAt: row.at,
      createdByName:
        typeof meta.createdByName === "string" && meta.createdByName.trim()
          ? meta.createdByName.trim()
          : "Administration",
    });
  }
  return items;
}

export async function createStudentAnnouncement(params: {
  staffId: string;
  createdByName: string;
  title: string;
  message: string;
  priority: "normal" | "urgent";
}): Promise<StudentAnnouncementItem> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await writeAuditLog({
    staffId: params.staffId,
    action: "STUDENT_ANNOUNCEMENT",
    targetId: id,
    meta: {
      title: params.title,
      message: params.message,
      priority: params.priority,
      createdByName: params.createdByName,
    },
  });
  return {
    id,
    title: params.title,
    message: params.message,
    priority: params.priority,
    createdAt: now,
    createdByName: params.createdByName,
  };
}

export async function deleteStudentAnnouncement(
  staffId: string,
  announcementId: string
): Promise<void> {
  await writeAuditLog({
    staffId,
    action: "STUDENT_ANNOUNCEMENT_DELETED",
    targetId: announcementId,
    meta: { deletedAt: new Date().toISOString() },
  });
}

export async function getRegistrationCampaign(): Promise<RegistrationCampaignState> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("audit_log")
    .select("at, meta")
    .eq("action", "REGISTRATION_CAMPAIGN_UPDATED")
    .order("at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data) return DEFAULT_CAMPAIGN;
  const meta = (data.meta as Record<string, unknown> | null) ?? {};
  return {
    active: Boolean(meta.active),
    headline:
      typeof meta.headline === "string" && meta.headline.trim()
        ? meta.headline.trim()
        : DEFAULT_CAMPAIGN.headline,
    message:
      typeof meta.message === "string" && meta.message.trim()
        ? meta.message.trim()
        : DEFAULT_CAMPAIGN.message,
    deadlineText:
      typeof meta.deadlineText === "string" && meta.deadlineText.trim()
        ? meta.deadlineText.trim()
        : DEFAULT_CAMPAIGN.deadlineText,
    targetLabel:
      typeof meta.targetLabel === "string" && meta.targetLabel.trim()
        ? meta.targetLabel.trim()
        : DEFAULT_CAMPAIGN.targetLabel,
    ctaLabel:
      typeof meta.ctaLabel === "string" && meta.ctaLabel.trim()
        ? meta.ctaLabel.trim()
        : DEFAULT_CAMPAIGN.ctaLabel,
    updatedAt: data.at,
  };
}

export async function updateRegistrationCampaign(
  staffId: string,
  input: Omit<RegistrationCampaignState, "updatedAt">
): Promise<RegistrationCampaignState> {
  const now = new Date().toISOString();
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from("audit_log").insert({
    staff_id: staffId,
    action: "REGISTRATION_CAMPAIGN_UPDATED",
    target_id: null,
    meta: { ...input },
  });
  if (error) {
    throw new Error(`Failed to save campaign: ${error.message}`);
  }
  return { ...input, updatedAt: now };
}

export async function submitStudentFeedback(input: {
  fullName: string;
  regId?: string | null;
  category: "registration" | "payment" | "pass" | "general";
  message: string;
}): Promise<StudentFeedbackItem> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const admin = createSupabaseAdminClient();
  await admin.from("audit_log").insert({
    staff_id: null,
    action: "STUDENT_FEEDBACK",
    target_id: id,
    meta: {
      fullName: input.fullName,
      regId: input.regId || null,
      category: input.category,
      message: input.message,
    },
  });
  return {
    id,
    fullName: input.fullName,
    regId: input.regId || null,
    category: input.category,
    message: input.message,
    status: "open",
    createdAt: now,
    updatedAt: null,
  };
}

export async function listStudentFeedback(
  limit = 120
): Promise<StudentFeedbackItem[]> {
  const admin = createSupabaseAdminClient();
  const [{ data: feedbackRows }, { data: statusRows }] = await Promise.all([
    admin
      .from("audit_log")
      .select("target_id, at, meta")
      .eq("action", "STUDENT_FEEDBACK")
      .order("at", { ascending: false })
      .limit(limit),
    admin
      .from("audit_log")
      .select("target_id, at, meta")
      .eq("action", "STUDENT_FEEDBACK_STATUS")
      .order("at", { ascending: true })
      .limit(300),
  ]);

  const statusMap = new Map<
    string,
    { status: "open" | "reviewed" | "resolved"; updatedAt: string }
  >();
  for (const s of statusRows ?? []) {
    if (!s.target_id) continue;
    const meta = (s.meta as Record<string, unknown> | null) ?? {};
    const st =
      meta.status === "resolved"
        ? "resolved"
        : meta.status === "reviewed"
          ? "reviewed"
          : "open";
    statusMap.set(s.target_id, { status: st, updatedAt: s.at });
  }

  const items: StudentFeedbackItem[] = [];
  for (const row of feedbackRows ?? []) {
    if (!row.target_id) continue;
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    const cat =
      meta.category === "payment" ||
      meta.category === "pass" ||
      meta.category === "registration"
        ? meta.category
        : "general";
    const statusInfo = statusMap.get(row.target_id);
    items.push({
      id: row.target_id,
      fullName:
        typeof meta.fullName === "string" && meta.fullName.trim()
          ? meta.fullName.trim()
          : "Student",
      regId: typeof meta.regId === "string" && meta.regId ? meta.regId : null,
      category: cat,
      message: typeof meta.message === "string" ? meta.message : "",
      status: statusInfo?.status ?? "open",
      createdAt: row.at,
      updatedAt: statusInfo?.updatedAt ?? null,
    });
  }
  return items;
}

export async function updateStudentFeedbackStatus(
  staffId: string,
  feedbackId: string,
  status: "open" | "reviewed" | "resolved"
): Promise<void> {
  await writeAuditLog({
    staffId,
    action: "STUDENT_FEEDBACK_STATUS",
    targetId: feedbackId,
    meta: { status },
  });
}
