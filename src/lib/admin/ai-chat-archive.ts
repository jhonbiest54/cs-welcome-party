import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";

export interface CrGrChatArchiveRow {
  id: number;
  at: string;
  userId: string;
  fullName: string;
  role: "cr" | "gr";
  classLabel: string;
  topic: string;
  userMessage: string;
  assistantReply: string;
  provider: string;
  blocked: boolean;
  violationType: string | null;
}

export interface CrGrChatSummaryStats {
  totalTurns: number;
  uniqueUsers: number;
  blockedCount: number;
  topTopics: Array<{ topic: string; count: number }>;
}

const MAX_LOGGED_TEXT = 1500;

export function classifyChatTopic(text: string): string {
  const lower = text.toLowerCase();
  if (/\b(easypaisa|jazzcash|bank|iban|account|number|payment number)\b/.test(lower)) {
    return "Payment Account Numbers";
  }
  if (/\b(settlement|transfer|handover|cash|trx|receipt|slip)\b/.test(lower)) {
    return "Settlement & Cash Transfer";
  }
  if (/\b(register|registration|add student|enroll|cnic|mobile)\b/.test(lower)) {
    return "Student Registration";
  }
  if (/\b(pass|passes|qr|download|approved|pending|status|rejected)\b/.test(lower)) {
    return "Passes & Status Tracking";
  }
  if (/\b(due|dues|balance|remaining|collected|how much|total|hisab)\b/.test(lower)) {
    return "Collections & Pending Dues";
  }
  if (/\b(own fee|onboarding|my fee|cr fee|gr fee)\b/.test(lower)) {
    return "CR/GR Own Fee & Onboarding";
  }
  if (/\b(announcement|notice|message|update)\b/.test(lower)) {
    return "Announcements & Notices";
  }
  return "General Portal Guidance";
}

export async function recordCrGrChatTurn(params: {
  userId: string;
  fullName: string;
  role: "cr" | "gr";
  classLabel: string;
  userMessage: string;
  assistantReply: string;
  provider: string;
  blocked?: boolean;
  violationType?: string;
}): Promise<void> {
  try {
    const supabase = createSupabaseAdminClient();
    const topic = classifyChatTopic(params.userMessage);

    await supabase.from("audit_log").insert({
      staff_id: params.userId,
      action: "AI_CHAT_TURN",
      target_id: params.userId,
      meta: {
        role: params.role,
        fullName: params.fullName.slice(0, 120),
        classLabel: params.classLabel.slice(0, 80),
        topic,
        userMessage: params.userMessage.slice(0, MAX_LOGGED_TEXT),
        assistantReply: params.assistantReply.slice(0, MAX_LOGGED_TEXT),
        provider: params.provider,
        blocked: Boolean(params.blocked),
        violationType: params.violationType ?? null,
      },
    });
  } catch {
    // Non-blocking: chat archiving failure must never break AI chat responses
  }
}

export async function listCrGrChatArchive(limit = 300): Promise<{
  rows: CrGrChatArchiveRow[];
  stats: CrGrChatSummaryStats;
}> {
  const supabase = createSupabaseAdminClient();
  const { data } = await supabase
    .from("audit_log")
    .select("id, at, staff_id, target_id, meta")
    .eq("action", "AI_CHAT_TURN")
    .order("at", { ascending: false })
    .limit(limit);

  const rows: CrGrChatArchiveRow[] = [];
  const uniqueUsers = new Set<string>();
  const topicCounts = new Map<string, number>();
  let blockedCount = 0;

  for (const row of data ?? []) {
    const meta = (row.meta as Record<string, unknown> | null) ?? {};
    const role = meta.role === "gr" ? "gr" : "cr";
    const userId =
      typeof row.staff_id === "string"
        ? row.staff_id
        : typeof row.target_id === "string"
          ? row.target_id
          : "unknown";
    const blocked = Boolean(meta.blocked);
    const topic =
      typeof meta.topic === "string" && meta.topic.trim()
        ? meta.topic.trim()
        : "General Portal Guidance";

    uniqueUsers.add(userId);
    if (blocked) blockedCount += 1;
    topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);

    rows.push({
      id: row.id,
      at: row.at,
      userId,
      fullName:
        typeof meta.fullName === "string" && meta.fullName.trim()
          ? meta.fullName.trim()
          : "CR/GR Staff",
      role,
      classLabel:
        typeof meta.classLabel === "string" ? meta.classLabel : "Assigned Class",
      topic,
      userMessage:
        typeof meta.userMessage === "string" ? meta.userMessage : "",
      assistantReply:
        typeof meta.assistantReply === "string" ? meta.assistantReply : "",
      provider:
        typeof meta.provider === "string" ? meta.provider : "unknown",
      blocked,
      violationType:
        typeof meta.violationType === "string" ? meta.violationType : null,
    });
  }

  const topTopics = Array.from(topicCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([topic, count]) => ({ topic, count }));

  return {
    rows,
    stats: {
      totalTurns: rows.length,
      uniqueUsers: uniqueUsers.size,
      blockedCount,
      topTopics,
    },
  };
}

export async function getRecurringQuestionPatterns(
  client?: SupabaseClient<Database>
): Promise<string[]> {
  try {
    const supabase = client ?? createSupabaseAdminClient();
    const { data } = await supabase
      .from("audit_log")
      .select("meta")
      .eq("action", "AI_CHAT_TURN")
      .order("at", { ascending: false })
      .limit(120);

    const counts = new Map<string, number>();
    for (const row of data ?? []) {
      const meta = (row.meta as Record<string, unknown> | null) ?? {};
      if (meta.blocked) continue;
      const topic = typeof meta.topic === "string" ? meta.topic.trim() : "";
      if (!topic) continue;
      counts.set(topic, (counts.get(topic) ?? 0) + 1);
    }

    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([topic]) => topic);
  } catch {
    return [];
  }
}

export async function getAiBotNudgesEnabled(): Promise<boolean> {
  try {
    const supabase = createSupabaseAdminClient();
    const { data } = await supabase
      .from("audit_log")
      .select("meta")
      .eq("action", "AI_BOT_NUDGE_SETTING")
      .order("at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const meta = (data?.meta as Record<string, unknown> | null) ?? null;
    if (meta && typeof meta.enabled === "boolean") {
      return meta.enabled;
    }
    return true;
  } catch {
    return true;
  }
}

export async function setAiBotNudgesEnabled(
  enabled: boolean,
  staffId: string
): Promise<boolean> {
  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.from("audit_log").insert({
    staff_id: staffId,
    action: "AI_BOT_NUDGE_SETTING",
    target_id: null,
    meta: { enabled },
  });
  if (error) {
    throw new Error(`Failed to persist nudge setting: ${error.message}`);
  }
  return enabled;
}
