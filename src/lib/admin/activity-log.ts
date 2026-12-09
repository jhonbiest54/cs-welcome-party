import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { stripRoleFromName } from "@/lib/format/author";

export interface ActivityLogRow {
  id: number;
  at: string;
  action: string;
  category: "staff" | "finance" | "registrations" | "settings" | "notices" | "other";
  summary: string;
  actorName: string;
  actorRole: string;
  targetId: string | null;
  details: string;
}

function classifyCategory(
  action: string
): ActivityLogRow["category"] {
  if (
    action.includes("STAFF") ||
    action.includes("ALLOWLIST") ||
    action.includes("ONBOARDING") ||
    action.includes("PASSWORD")
  ) {
    return "staff";
  }
  if (
    action.includes("TRANSFER") ||
    action.includes("OWN_FEE") ||
    action.includes("PAYMENT") ||
    action.includes("EXPENSE") ||
    action.includes("CASH")
  ) {
    return "finance";
  }
  if (action.includes("REG_") || action.includes("STUDENT")) {
    return "registrations";
  }
  if (action.includes("ANNOUNCEMENT") || action === "CR_DIRECT_MESSAGE") {
    return "notices";
  }
  if (action.includes("SETTING") || action.includes("CR_PASSES")) {
    return "settings";
  }
  return "other";
}

function summarizeAction(action: string, meta: Record<string, unknown>): string {
  switch (action) {
    case "ALLOWLIST_UPSERT":
      return `Allowed / Activated CR: ${meta.email ?? ""}`;
    case "ALLOWLIST_TOGGLE":
      return `Allowlist active=${String(meta.active ?? "")}`;
    case "CR_ONBOARDING_DECISION":
      return `CR Onboarding: ${String(meta.decision ?? "")} (${meta.email ?? ""})`;
    case "CREATE_STAFF_ACCOUNT":
      return `Created ${String(meta.role ?? "").toUpperCase()} account: ${meta.email ?? ""}`;
    case "STAFF_PASSWORD_RESET":
      return "Updated staff / CR password";
    case "STAFF_TOGGLE_ACTIVE":
      return `Changed staff active status to ${String(meta.active ?? "")}`;
    case "STAFF_ACCOUNT_DELETED":
      return `Deleted ${String(meta.role ?? "").toUpperCase()} account: ${meta.fullName ?? ""} (${meta.email ?? ""})`;
    case "CR_OWN_FEE_PREPARED": {
      const tag = meta.crRole === "gr" ? "GR" : "CR";
      return `${tag} prepared own fee settlement (${meta.regId ?? ""} · ${meta.amount ?? 2000} PKR)`;
    }
    case "CR_OWN_FEE_REMIND_LATER":
      return "CR/GR snoozed own fee reminder for 18 hours";
    case "CR_OWN_FEE_VERIFIED": {
      const tag = meta.crRole === "gr" ? "GR" : "CR";
      return `Verified ${tag} Own Fee (${meta.amount ?? 2000} PKR)`;
    }
    case "CR_OWN_FEE_REVERSED": {
      const tag = meta.crRole === "gr" ? "GR" : "CR";
      return `Reversed ${tag} Own Fee (${meta.regId ?? ""} · ${meta.amount ?? 2000} PKR rejected)`;
    }
    case "CR_TRANSFER_SUBMITTED": {
      const tag = meta.crRole === "gr" ? "GR" : "CR";
      return `${meta.crName ?? tag} submitted ${meta.isOwnFee ? `${tag} Own Fee` : "Settlement"} (${meta.amount ?? 0} PKR via ${String(meta.method ?? "cash").toUpperCase()})`;
    }
    case "CR_TRANSFER_APPROVED":
      return `Approved settlement (${meta.amount ?? 0} PKR · ${meta.approvedStudentsCount ?? 0} passes)`;
    case "CR_TRANSFER_REJECTED":
      return `Rejected settlement (${meta.amount ?? 0} PKR)`;
    case "CR_STUDENT_REGISTERED":
      return `${meta.crName ?? "CR"} recorded student ${meta.studentName ?? ""} (${meta.regId ?? ""})`;
    case "CR_APPLICATION_SUBMITTED":
      return `${meta.fullName ?? "Applicant"} applied as CR (${String(meta.program ?? "").toUpperCase()} Sem ${meta.semester ?? ""} ${meta.section ?? ""})`;
    case "UPDATE_EVENT_SETTINGS":
      return `Updated Event Settings (Fee: ${meta.feeAmount ?? ""} PKR, Card v${meta.cardVersion ?? ""})`;
    case "TOGGLE_CR_PASSES":
      return `CR Pass Downloads ${meta.enabled ? "ENABLED" : "DISABLED"}`;
    case "CR_APPLICATIONS_SETTING":
      return `CR Self-Applications (/cr/apply) ${meta.open ? "OPENED" : "CLOSED"}`;
    case "CREATE_PAYMENT_ACCOUNT":
      return `Added payment account: ${meta.label ?? ""}`;
    case "UPDATE_PAYMENT_ACCOUNT":
      return `Updated payment account: ${meta.label ?? ""}`;
    case "TOGGLE_PAYMENT_ACCOUNT":
      return `Payment account active=${String(meta.active ?? "")}`;
    case "CR_ANNOUNCEMENT":
      return `Published CR Announcement: ${meta.title ?? ""}`;
    case "CR_ANNOUNCEMENT_DELETED":
      return "Removed CR Announcement";
    case "CR_ANNOUNCEMENT_SEEN":
      return "CR opened/viewed announcement";
    case "CR_ANNOUNCEMENT_ACK":
      return "CR acknowledged announcement";
    case "CR_DIRECT_MESSAGE":
      return `Sent direct message to ${meta.targetName ?? "CR/GR"}: ${meta.title ?? ""}`;
    case "PAYMENT_SUBMISSION_CONFIRMED":
      return `Sent instant verification confirmation (${meta.amount ?? 0} PKR · ${String(meta.method ?? "").toUpperCase()})`;
    case "PAYMENT_VERIFICATION_DELAY_REMINDER":
      return `Sent 2h pending verification apology (${meta.amount ?? 0} PKR · ${String(meta.method ?? "").toUpperCase()})`;
    case "EDIT_STUDENT_RECORD":
      return `Updated student ${meta.fullName ?? ""} (${meta.regId ?? ""})${meta.passSynced ? " & synced pass" : ""}`;
    case "PASSES_ZIP_DOWNLOADED":
      return `Downloaded passes ZIP (${meta.count ?? 0} pass${Number(meta.count ?? 0) === 1 ? "" : "es"})`;
    case "CR_PASSES_HANDED_OVER":
      return `Handed over ${meta.handedOverCount ?? 0} passes to ${meta.crName ?? "CR/GR"}`;
    case "CR_PASSES_HANDOVER_UNDONE":
      return `Unmarked passes handover for ${meta.crName ?? "CR/GR"}`;
    case "CREATE_EXPENSE":
      return `Recorded expense "${meta.title ?? "Expense"}" (${meta.amount ?? 0} PKR)`;
    case "UPDATE_EXPENSE":
      return `Updated expense "${meta.title ?? "Expense"}" (${meta.amount ?? 0} PKR)`;
    case "DELETE_EXPENSE":
      return `Deleted expense "${meta.title ?? "Expense"}" (${meta.amount ?? 0} PKR)`;
    default:
      return action.replace(/_/g, " ");
  }
}

export async function getSuperAdminActivityLog(
  limit = 1000
): Promise<ActivityLogRow[]> {
  const admin = createSupabaseAdminClient();
  const [{ data: logs }, { data: staffRows }] = await Promise.all([
    admin
      .from("audit_log")
      .select("id, at, staff_id, action, target_id, meta")
      .neq("action", "CR_CREDENTIAL_SNAPSHOT")
      .order("at", { ascending: false })
      .limit(limit),
    admin.from("staff_profiles").select("user_id, full_name, role"),
  ]);

  const staffMap = new Map(
    (staffRows ?? []).map((s) => [s.user_id, { name: s.full_name, role: s.role }])
  );

  return (logs ?? []).map((row) => {
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    const actor = row.staff_id ? staffMap.get(row.staff_id) : undefined;
    const cleanMetaEntries = Object.entries(meta)
      .filter(([k]) => k !== "enc")
      .map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);

    return {
      id: row.id,
      at: row.at,
      action: row.action,
      category: classifyCategory(row.action),
      summary: summarizeAction(row.action, meta),
      actorName: stripRoleFromName(actor?.name, "System"),
      actorRole: actor?.role ? actor.role.toUpperCase() : "SYSTEM",
      targetId: row.target_id,
      details: cleanMetaEntries.join(" · "),
    };
  });
}
