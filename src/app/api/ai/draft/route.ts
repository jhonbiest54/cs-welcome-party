import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { getRecipientCrDraftContext } from "@/lib/ai/context";
import { buildDraftPrompts, normalizeDraftOutput } from "@/lib/ai/prompts";
import { enforceAiRateLimit } from "@/lib/ai/rate-limit";
import { AiRouterError, callAi } from "@/lib/ai/router";
import type { AiDraftResponseBody } from "@/lib/ai/types";

const MAX_DRAFT_BODY_BYTES = 32 * 1024;

const draftRequestSchema = z.object({
  target: z.enum(["announcement", "direct_message"]),
  language: z.enum(["en", "ur"]),
  notes: z
    .string()
    .trim()
    .min(3, "Notes must be at least 3 characters.")
    .max(1500, "Notes must be 1,500 characters or fewer."),
  priority: z.enum(["normal", "urgent"]).optional().default("normal"),
  recipientContext: z
    .object({
      crStaffId: z.string().trim().uuid("Invalid CR/GR account ID."),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const session = await checkStaffSession({
      allowedRoles: ["admin", "super_admin"],
      requireAdminAal2: false,
    });

    if (!session.ok) {
      return NextResponse.json(
        {
          error:
            session.code === "UNAUTHENTICATED"
              ? "Authentication required."
              : "Only administrators can generate AI drafts.",
        },
        { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
      );
    }

    const rl = await enforceAiRateLimit("draft", session.profile.user_id);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many draft requests. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MAX_DRAFT_BODY_BYTES) {
        return NextResponse.json(
          { error: "Draft request payload is too large." },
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

    if (Buffer.byteLength(rawText, "utf8") > MAX_DRAFT_BODY_BYTES) {
      return NextResponse.json(
        { error: "Draft request payload is too large." },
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

    const parsed = draftRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid draft request." },
        { status: 400 }
      );
    }

    const recipientSummary = parsed.data.recipientContext?.crStaffId
      ? await getRecipientCrDraftContext(parsed.data.recipientContext.crStaffId)
      : null;

    if (parsed.data.recipientContext?.crStaffId && !recipientSummary) {
      return NextResponse.json(
        { error: "CR or GR recipient not found." },
        { status: 404 }
      );
    }

    const { systemPrompt, userPrompt } = buildDraftPrompts(
      parsed.data,
      recipientSummary
    );

    const result = await callAi({
      systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
      jsonMode: true,
      maxOutputTokens: 700,
      temperature: 0.3,
    });

    const { title, message } = normalizeDraftOutput(result.text, parsed.data);

    const responseBody: AiDraftResponseBody = {
      ok: true,
      title,
      message,
      priority: parsed.data.priority,
      language: parsed.data.language,
      provider: result.provider,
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
