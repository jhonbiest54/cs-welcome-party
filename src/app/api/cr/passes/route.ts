import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { issueOrRegeneratePassForRegistration } from "@/lib/pass/renderer";

const crPassSchema = z.object({
  registrationId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  const session = await checkStaffSession({
    allowedRoles: ["cr", "gr"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    return NextResponse.json(
      { error: "CR authorization failed." },
      { status: session.code === "UNAUTHENTICATED" ? 401 : 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = crPassSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid student registration ID." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();

  const [{ data: settings }, { data: reg }] = await Promise.all([
    admin
      .from("event_settings")
      .select("cr_passes_enabled, card_version")
      .eq("id", 1)
      .maybeSingle(),
    admin
      .from("registrations")
      .select("id, reg_id, full_name, status, collected_by_staff_id")
      .eq("id", parsed.data.registrationId)
      .maybeSingle(),
  ]);

  if (!settings?.cr_passes_enabled) {
    return NextResponse.json(
      { error: "Pass downloads are currently locked by Admin." },
      { status: 403 }
    );
  }

  if (!reg || reg.collected_by_staff_id !== session.userId) {
    return NextResponse.json(
      { error: "Student registration not found under your CR account." },
      { status: 404 }
    );
  }

  if (reg.status !== "approved") {
    return NextResponse.json(
      { error: "This student is not approved yet." },
      { status: 409 }
    );
  }

  const { data: existingPass } = await admin
    .from("passes")
    .select("card_path, card_version, revoked")
    .eq("registration_id", reg.id)
    .maybeSingle();

  if (existingPass?.revoked) {
    return NextResponse.json(
      { error: "This pass has been revoked by Admin." },
      { status: 403 }
    );
  }

  const targetCardVersion = settings?.card_version ?? 1;
  let cardPath = existingPass?.card_path ?? null;
  const isStale = (existingPass?.card_version ?? 0) < targetCardVersion;
  if (!cardPath || isStale) {
    const issued = await issueOrRegeneratePassForRegistration({
      registrationId: reg.id,
      adminUserId: session.userId,
      rotateSalt: false,
    });
    cardPath = issued.cardPath;
  }

  const { data: signed, error: signErr } = await admin.storage
    .from("cards")
    .createSignedUrl(cardPath, 300, {
      download: `${reg.full_name.replace(/[^a-zA-Z0-9_-]+/g, "_")}-${reg.reg_id}.png`,
    });

  if (signErr || !signed?.signedUrl) {
    return NextResponse.json(
      { error: "Failed to generate pass download link." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    regId: reg.reg_id,
    downloadUrl: signed.signedUrl,
  });
}
