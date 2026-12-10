import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { buildAiContextForUser } from "@/lib/ai/context";
import {
  buildChatSystemPrompt,
  resolveAiLanguage,
  sanitizeHumanAiReply,
} from "@/lib/ai/prompts";
import { detectAiGuardrailViolation } from "@/lib/ai/guardrails";
import { enforceAiRateLimit } from "@/lib/ai/rate-limit";
import { AiRouterError, callAi } from "@/lib/ai/router";
import { buildOfflineFallbackReply } from "@/lib/ai/offline-fallback";
import { recordCrGrChatTurn } from "@/lib/admin/ai-chat-archive";
import type {
  AiActionLink,
  AiChatMessage,
  AiChatResponseBody,
  ScopedAiSnapshot,
} from "@/lib/ai/types";

export const maxDuration = 30;

const MAX_CHAT_BODY_BYTES = 64 * 1024;

const chatHistoryItemSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z
    .string()
    .trim()
    .min(1, "History message cannot be empty.")
    .max(3500, "History message must be 3,500 characters or fewer."),
});

const chatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Please enter a message.")
    .max(1200, "Message must be 1,200 characters or fewer."),
  history: z
    .array(chatHistoryItemSchema)
    .max(8, "Conversation history is limited to 8 messages.")
    .optional(),
  // Single-language consistency: always enforce English across UI and server responses
  language: z.enum(["auto", "en", "ur", "roman_ur"]).optional().default("en"),
});

function toWhatsAppUrl(phoneRaw: string): string {
  const digits = phoneRaw.replace(/\D/g, "");
  const intl = digits.startsWith("0") ? `92${digits.slice(1)}` : digits;
  return `https://wa.me/${intl || "923341043109"}`;
}

function buildRelevantActionLinks(
  message: string,
  reply: string,
  snapshot: ScopedAiSnapshot
): AiActionLink[] {
  const combined = `${message}\n${reply}`.toLowerCase();
  const links: AiActionLink[] = [];
  const seen = new Set<string>();

  const add = (link: AiActionLink) => {
    if (seen.has(link.href)) return;
    seen.add(link.href);
    links.push(link);
  };

  if (/\b(register|registration|add student|enroll|signup|sign up)\b/.test(combined)) {
    add({
      label: snapshot.scope === "cr_gr" ? "Student Registration" : "Registrations",
      href: snapshot.scope === "cr_gr" ? "/cr?tab=collect" : "/admin/registrations",
    });
  }

  if (/\b(settlement|transfer|cash|easypaisa|jazzcash|bank|payment|pay|trx|due|dues|fee)\b/.test(combined)) {
    add({
      label: snapshot.scope === "cr_gr" ? "Settlement & Transfer Desk" : "Cash & Settlements",
      href: snapshot.scope === "cr_gr" ? "/cr?tab=transfer" : "/admin/cash",
    });
  }

  if (/\b(pass|passes|qr|download|status|pending|approved|rejected)\b/.test(combined)) {
    add({
      label:
        snapshot.scope === "cr_gr"
          ? snapshot.event.crPassesEnabled
            ? "Students & Passes"
            : "Students Status"
          : "View Status Portal",
      href: snapshot.scope === "cr_gr" ? "/cr?tab=collect" : "/status",
    });
  }

  if (/\b(announcement|announcements|notice|updates)\b/.test(combined)) {
    add({
      label: snapshot.scope === "cr_gr" ? "CR/GR Portal" : "Announcements",
      href: snapshot.scope === "cr_gr" ? "/cr?tab=collect" : "/admin/announcements",
    });
  }

  if (
    snapshot.scope === "cr_gr" &&
    /\b(whatsapp|support|help|contact|issue|problem|admin|stuck|error)\b/.test(combined)
  ) {
    add({
      label: "WhatsApp Support",
      href: toWhatsAppUrl(snapshot.event.adminContactPhone),
      external: true,
    });
  }

  return links.slice(0, 3);
}

export async function POST(request: NextRequest) {
  try {
    const session = await checkStaffSession({
      allowedRoles: ["cr", "gr", "admin", "super_admin"],
      requireAdminAal2: false,
    });

    if (!session.ok) {
      return NextResponse.json(
        {
          error:
            session.code === "UNAUTHENTICATED"
              ? "Authentication required."
              : "You do not have permission to use the AI assistant.",
        },
        { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
      );
    }

    const rl = await enforceAiRateLimit("chat", session.profile.user_id);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many AI chat requests. Please wait a moment and try again." },
        { status: 429 }
      );
    }

    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_CHAT_BODY_BYTES) {
        return NextResponse.json(
          { error: "Chat request payload is too large." },
          { status: 413 }
        );
      }
    }

    let rawText: string;
    try {
      rawText = await request.text();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    if (Buffer.byteLength(rawText, "utf8") > MAX_CHAT_BODY_BYTES) {
      return NextResponse.json(
        { error: "Chat request payload is too large." },
        { status: 413 }
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }

    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid chat request." },
        { status: 400 }
      );
    }

    const resolvedLang = resolveAiLanguage(parsed.data.message, parsed.data.language);
    const scope =
      session.profile.role === "admin" || session.profile.role === "super_admin"
        ? "admin"
        : "cr_gr";

    const violation = detectAiGuardrailViolation(parsed.data.message);
    if (violation) {
      if (session.profile.role === "cr" || session.profile.role === "gr") {
        const classLabel = `${(session.profile.assigned_program ?? "bscs").toUpperCase()} Sem ${session.profile.assigned_semester ?? 1} (${session.profile.assigned_section ?? "A"})`;
        void recordCrGrChatTurn({
          userId: session.profile.user_id,
          fullName: session.profile.full_name,
          role: session.profile.role,
          classLabel,
          userMessage: parsed.data.message,
          assistantReply: violation.userMessage,
          provider: "guardrail",
          blocked: true,
          violationType: violation.type,
        });
      }
      const blockedBody: AiChatResponseBody = {
        ok: true,
        reply: violation.userMessage,
        language: resolvedLang,
        provider: "guardrail",
        scope,
        blocked: true,
        violationType: violation.type,
      };
      return NextResponse.json(blockedBody);
    }

    const snapshot = await buildAiContextForUser(session.profile);
    const systemPrompt = buildChatSystemPrompt(snapshot, resolvedLang);

    const messages: AiChatMessage[] = [
      ...(parsed.data.history ?? []),
      { role: "user", content: parsed.data.message },
    ];

    let replyText = "";
    let usedProvider: AiChatResponseBody["provider"] = "offline";

    try {
      const result = await callAi({
        systemPrompt,
        messages,
        maxOutputTokens: 1800,
        temperature: 0.25,
        timeoutMs: 6000,
        providerOrder: ["groq", "gemini", "openrouter"],
      });
      replyText = sanitizeHumanAiReply(result.text);
      usedProvider = result.provider;
    } catch {
      // Seamless offline/outage fallback: never leave CR/GR/Admin with a dead error
      replyText = sanitizeHumanAiReply(
        buildOfflineFallbackReply(parsed.data.message, snapshot)
      );
      usedProvider = "offline";
    }

    const actionLinks = buildRelevantActionLinks(
      parsed.data.message,
      replyText,
      snapshot
    );

    if (session.profile.role === "cr" || session.profile.role === "gr") {
      const classLabel = `${(session.profile.assigned_program ?? "bscs").toUpperCase()} Sem ${session.profile.assigned_semester ?? 1} (${session.profile.assigned_section ?? "A"})`;
      void recordCrGrChatTurn({
        userId: session.profile.user_id,
        fullName: session.profile.full_name,
        role: session.profile.role,
        classLabel,
        userMessage: parsed.data.message,
        assistantReply: replyText,
        provider: usedProvider,
        blocked: false,
      });
    }

    const responseBody: AiChatResponseBody = {
      ok: true,
      reply: replyText,
      language: resolvedLang,
      provider: usedProvider,
      scope: snapshot.scope,
      ...(actionLinks.length > 0 ? { actionLinks } : {}),
    };

    return NextResponse.json(responseBody);
  } catch (err) {
    if (err instanceof AiRouterError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { error: "Unable to process AI request right now." },
      { status: 500 }
    );
  }
}
