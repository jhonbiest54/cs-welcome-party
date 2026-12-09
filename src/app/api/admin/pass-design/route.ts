import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminApi } from "@/lib/admin/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { passDesignConfigSchema } from "@/lib/pass/design";
import {
  getPassDesignConfig,
  savePassDesignConfig,
} from "@/lib/pass/design-server";
import {
  generatePassVisualSeal,
  loadPassDesignAssets,
  renderPassCardPng,
} from "@/lib/pass/renderer";

export async function GET() {
  const auth = await requireAdminApi({ superAdminOnly: true });
  if (!auth.ok) return auth.response;

  const admin = createSupabaseAdminClient();
  const [config, { data: settings }] = await Promise.all([
    getPassDesignConfig(),
    admin.from("event_settings").select("card_version").eq("id", 1).single(),
  ]);

  const cardVersion = settings?.card_version ?? 1;
  const { count: staleCount } = await admin
    .from("passes")
    .select("*", { count: "exact", head: true })
    .lt("card_version", cardVersion)
    .eq("revoked", false);

  return NextResponse.json({
    ok: true,
    config,
    cardVersion,
    stalePassesCount: staleCount ?? 0,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi({ superAdminOnly: true });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = passDesignConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid pass design configuration." },
      { status: 400 }
    );
  }

  const { config, cardVersion } = await savePassDesignConfig(
    parsed.data,
    auth.userId
  );

  const admin = createSupabaseAdminClient();
  const { count: staleCount } = await admin
    .from("passes")
    .select("*", { count: "exact", head: true })
    .lt("card_version", cardVersion)
    .eq("revoked", false);

  revalidatePath("/admin/settings");
  revalidatePath("/admin");

  return NextResponse.json({
    ok: true,
    config,
    cardVersion,
    stalePassesCount: staleCount ?? 0,
  });
}

const previewSampleStudentSchema = z.object({
  fullName: z.string().trim().min(1).max(60).optional(),
  regId: z.string().trim().min(1).max(30).optional(),
  program: z.string().trim().min(1).max(24).optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  section: z.string().trim().min(1).max(8).optional(),
});

export async function PUT(request: NextRequest) {
  const auth = await requireAdminApi({ superAdminOnly: true });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = passDesignConfigSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid preview design payload." },
      { status: 400 }
    );
  }

  const parsedSample = previewSampleStudentSchema.safeParse(
    body && typeof body === "object" && "sampleStudent" in body
      ? (body as { sampleStudent?: unknown }).sampleStudent
      : undefined
  );
  const sample = parsedSample.success ? parsedSample.data : {};
  const sampleRegId = sample.regId || "CS-2026-0001";
  const sampleFullName = sample.fullName || "Zaid Ali Khan";
  const sampleProgram = sample.program || "BSCS";
  const sampleSemester = sample.semester ?? 7;
  const sampleSection = sample.section || "A";

  const admin = createSupabaseAdminClient();
  const [{ data: settings }, assets] = await Promise.all([
    admin.from("event_settings").select("*").eq("id", 1).single(),
    loadPassDesignAssets(parsed.data),
  ]);

  const dateParts: string[] = [];
  if (settings?.event_date) {
    const d = new Date(settings.event_date);
    dateParts.push(
      Number.isNaN(d.getTime())
        ? settings.event_date
        : new Intl.DateTimeFormat("en-PK", {
            timeZone: "Asia/Karachi",
            day: "numeric",
            month: "short",
            year: "numeric",
          }).format(d)
    );
  } else {
    dateParts.push("17 Dec 2026");
  }
  if (settings?.doors_open_time) dateParts.push(settings.doors_open_time);

  const sampleHash =
    "9a7f3e2c81b04d5e6f1234567890abcdef1234567890abcdef1234567890abcd";
  const cardVersion = (settings?.card_version ?? 1) + 1;
  const visualSeal = generatePassVisualSeal(
    sampleRegId,
    sampleHash,
    cardVersion,
    new Date().toISOString()
  );

  const pngBuffer = await renderPassCardPng({
    regId: sampleRegId,
    fullName: sampleFullName,
    program: sampleProgram,
    semester: sampleSemester,
    section: sampleSection,
    departmentName:
      settings?.department_name ?? "Department of Computer Science",
    eventTitle:
      settings?.event_title ?? "AWKUM CS Welcome & Farewell Party 2026",
    dateLine: dateParts.join(" · "),
    venueLine: settings?.venue || "Main Auditorium, AWKUM Garden Campus",
    passHash: sampleHash,
    cardVersion,
    visualSeal,
    photoBuffer: null,
    design: parsed.data,
    backgroundBuffer: assets.backgroundBuffer,
    signatureBuffer: assets.signatureBuffer,
  });

  return NextResponse.json({
    ok: true,
    previewDataUrl: `data:image/png;base64,${pngBuffer.toString("base64")}`,
  });
}
