import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import { submitStudentFeedback } from "@/lib/notifications/student-portal";

const MAX_FEEDBACK_BODY_BYTES = 16 * 1024;

const feedbackSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your name.").max(100),
  regId: z.string().trim().max(32).optional(),
  category: z
    .enum(["registration", "payment", "pass", "general"])
    .default("general"),
  message: z
    .string()
    .trim()
    .min(8, "Please write at least 8 characters describing your issue or feedback.")
    .max(800, "Message must be 800 characters or fewer."),
});

function sanitizePlainText(raw: string): string {
  return raw.replace(/[<>]/g, "").trim();
}

export async function POST(request: NextRequest) {
  try {
    const ipHash = hashClientIp(request.headers.get("x-forwarded-for"));
    const rl = await enforceRateLimit("status", ipHash);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many submissions. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const len = Number(contentLengthHeader);
      if (Number.isFinite(len) && len > MAX_FEEDBACK_BODY_BYTES) {
        return NextResponse.json(
          { error: "Feedback payload is too large." },
          { status: 413 }
        );
      }
    }

    const rawText = await request.text().catch(() => "");
    if (!rawText || Buffer.byteLength(rawText, "utf8") > MAX_FEEDBACK_BODY_BYTES) {
      return NextResponse.json(
        { error: "Invalid or oversized feedback payload." },
        { status: 400 }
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

    const parsed = feedbackSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid feedback submission." },
        { status: 400 }
      );
    }

    const item = await submitStudentFeedback({
      fullName: sanitizePlainText(parsed.data.fullName),
      regId: parsed.data.regId ? sanitizePlainText(parsed.data.regId).toUpperCase() : null,
      category: parsed.data.category,
      message: sanitizePlainText(parsed.data.message),
    });

    return NextResponse.json(
      { ok: true, feedback: item },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to submit feedback right now. Please try again." },
      { status: 500 }
    );
  }
}
