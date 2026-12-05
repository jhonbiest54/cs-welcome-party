import { NextResponse } from "next/server";
import {
  getRegistrationCampaign,
  listStudentAnnouncements,
} from "@/lib/notifications/student-portal";

export const dynamic = "force-dynamic";

export async function GET() {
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
