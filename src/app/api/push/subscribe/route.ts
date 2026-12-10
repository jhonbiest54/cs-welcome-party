import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkStaffSession } from "@/lib/auth/staff";
import { getOptionalVapidEnv } from "@/lib/env";
import {
  enforceRateLimit,
  getClientIpFromHeaders,
  hashClientIp,
} from "@/lib/redis/ratelimit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const subscribeSchema = z.object({
  scope: z.enum(["student", "staff"]),
  subscription: z.object({
    endpoint: z.string().url().max(1200),
    keys: z.object({
      p256dh: z.string().min(10).max(500),
      auth: z.string().min(6).max(200),
    }),
  }),
  regId: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(25).optional(),
});

const unsubscribeSchema = z.object({
  endpoint: z.string().url().max(1200),
  regId: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(25).optional(),
});

function normalizeDigits(val: string): string {
  return val.replace(/\D/g, "");
}

export async function GET() {
  const vapid = getOptionalVapidEnv();
  return NextResponse.json({
    ok: true,
    enabled: Boolean(vapid),
    publicKey: vapid?.publicKey ?? null,
  });
}

export async function POST(request: NextRequest) {
  const ipHash = hashClientIp(getClientIpFromHeaders(request.headers));
  const rl = await enforceRateLimit("push", ipHash);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many subscription requests. Please wait a few minutes." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid push subscription payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  let registrationId: string | null = null;
  let staffUserId: string | null = null;

  if (parsed.data.scope === "staff") {
    const session = await checkStaffSession({
      allowedRoles: ["cr", "gr", "admin", "super_admin"],
      requireAdminAal2: false,
    });
    if (!session.ok) {
      return NextResponse.json({ error: "Staff authentication required." }, { status: 401 });
    }
    staffUserId = session.userId;
  } else if (parsed.data.regId || parsed.data.phone) {
    const cleanReg = (parsed.data.regId ?? "").trim().toUpperCase();
    const cleanPhone = normalizeDigits(parsed.data.phone ?? "");
    if (!cleanReg || cleanPhone.length < 10) {
      return NextResponse.json(
        { error: "Valid Registration ID and mobile number are required." },
        { status: 400 }
      );
    }
    const { data: reg } = await admin
      .from("registrations")
      .select("id, phone")
      .eq("reg_id", cleanReg)
      .maybeSingle();

    if (!reg || normalizeDigits(reg.phone).slice(-10) !== cleanPhone.slice(-10)) {
      return NextResponse.json(
        { error: "Registration ID and mobile number did not match." },
        { status: 403 }
      );
    }
    registrationId = reg.id;
  }

  const { data: existing } = await admin
    .from("push_subscriptions")
    .select("id, scope, registration_id, staff_user_id")
    .eq("endpoint", parsed.data.subscription.endpoint)
    .maybeSingle();

  if (existing) {
    if (
      (existing.staff_user_id && existing.staff_user_id !== staffUserId) ||
      (existing.registration_id &&
        registrationId &&
        existing.registration_id !== registrationId) ||
      (existing.scope === "staff" && parsed.data.scope !== "staff")
    ) {
      return NextResponse.json(
        { error: "Subscription endpoint belongs to another account." },
        { status: 403 }
      );
    }
  }

  const { error } = await admin.from("push_subscriptions").upsert(
    {
      endpoint: parsed.data.subscription.endpoint,
      p256dh: parsed.data.subscription.keys.p256dh,
      auth: parsed.data.subscription.keys.auth,
      scope: parsed.data.scope,
      registration_id: registrationId,
      staff_user_id: staffUserId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" }
  );

  if (error) {
    return NextResponse.json(
      { error: "Could not save push subscription." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, linkedRegistration: Boolean(registrationId) });
}

export async function DELETE(request: NextRequest) {
  const ipHash = hashClientIp(getClientIpFromHeaders(request.headers));
  const rl = await enforceRateLimit("push", ipHash);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a few minutes." },
      { status: 429 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = unsubscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid endpoint." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: existing } = await admin
    .from("push_subscriptions")
    .select("id, scope, registration_id, staff_user_id")
    .eq("endpoint", parsed.data.endpoint)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ ok: true });
  }

  if (existing.scope === "staff" && existing.staff_user_id) {
    const session = await checkStaffSession({
      allowedRoles: ["cr", "gr", "admin", "super_admin"],
      requireAdminAal2: false,
    });
    if (!session.ok || session.userId !== existing.staff_user_id) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 403 });
    }
  } else if (existing.registration_id) {
    const cleanReg = (parsed.data.regId ?? "").trim().toUpperCase();
    const cleanPhone = normalizeDigits(parsed.data.phone ?? "");
    if (!cleanReg || cleanPhone.length < 10) {
      return NextResponse.json({ error: "Verification required." }, { status: 403 });
    }
    const { data: reg } = await admin
      .from("registrations")
      .select("id, phone")
      .eq("id", existing.registration_id)
      .eq("reg_id", cleanReg)
      .maybeSingle();
    if (!reg || normalizeDigits(reg.phone).slice(-10) !== cleanPhone.slice(-10)) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 403 });
    }
  }

  await admin.from("push_subscriptions").delete().eq("id", existing.id);

  return NextResponse.json({ ok: true });
}
