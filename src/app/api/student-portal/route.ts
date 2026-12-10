import { NextResponse, type NextRequest } from "next/server";
import {
  enforceRateLimit,
  getClientIpFromHeaders,
  hashClientIp,
} from "@/lib/redis/ratelimit";
import {
  getRegistrationCampaign,
  listStudentAnnouncements,
} from "@/lib/notifications/student-portal";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const ipHash = hashClientIp(getClientIpFromHeaders(request.headers));
  const rl = await enforceRateLimit("publicGet", ipHash);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      { status: 429 }
    );
  }

  try {
    const [campaign, announcements] = await Promise.all([
      getRegistrationCampaign(),
      listStudentAnnouncements(12),
    ]);
    return NextResponse.json(
      { ok: true, campaign, announcements },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch {
    return NextResponse.json(
      { ok: true, campaign: null, announcements: [] },
      { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
