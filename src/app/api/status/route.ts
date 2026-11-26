import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { enforceRateLimit, hashClientIp } from "@/lib/redis/ratelimit";
import { verifyTurnstileToken } from "@/lib/security/turnstile";
import {
  buildStatusPayload,
  findRegistrationByRegIdAndPhone,
  GENERIC_STATUS_ERROR,
} from "@/lib/status/lookup";

const statusQuerySchema = z.object({
  regId: z.string().trim().min(6).max(32),
  phone: z.string().trim().min(10).max(20),
  turnstileToken: z.string().optional().default(""),
});

export async function POST(request: NextRequest) {
  try {
    const ipRaw = request.headers.get("x-forwarded-for");
    const ipHash = hashClientIp(ipRaw);

    const rl = await enforceRateLimit("status", ipHash);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many status checks. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = statusQuerySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: GENERIC_STATUS_ERROR }, { status: 404 });
    }

    const turnstile = await verifyTurnstileToken(
      parsed.data.turnstileToken,
      ipRaw
    );
    if (!turnstile.ok) {
      return NextResponse.json(
        { error: turnstile.error ?? "Security verification failed." },
        { status: 400 }
      );
    }

    const reg = await findRegistrationByRegIdAndPhone(
      parsed.data.regId,
      parsed.data.phone
    );
    if (!reg) {
      return NextResponse.json({ error: GENERIC_STATUS_ERROR }, { status: 404 });
    }

    const payload = await buildStatusPayload(reg);
    return NextResponse.json({ ok: true, registration: payload });
  } catch {
    return NextResponse.json(
      { error: "Unable to check status right now. Please try again." },
      { status: 500 }
    );
  }
}
