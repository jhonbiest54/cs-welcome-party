import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAdminApi, writeAuditLog } from "@/lib/admin/auth";
import { setCrApplicationsOpen } from "@/lib/settings/app-toggles";
import {
  getOnlinePaymentConfig,
  saveOnlinePaymentConfig,
} from "@/lib/settings/payment-config";

const eventSettingsSchema = z.object({
  action: z.literal("update_event"),
  eventTitle: z.string().trim().min(3).max(120),
  departmentName: z.string().trim().min(3).max(120),
  eventDate: z.string().trim().max(80).nullable().optional(),
  venue: z.string().trim().max(160).nullable().optional(),
  doorsOpenTime: z.string().trim().max(40).nullable().optional(),
  feeAmount: z.coerce.number().int().positive().max(50000),
  registrationOpen: z.boolean(),
  cashSubmissionsOpen: z.boolean(),
  crPassesEnabled: z.boolean().optional(),
  crApplicationsOpen: z.boolean().optional(),
  registrationDeadline: z.string().trim().max(80).nullable().optional(),
  maxSeats: z.coerce.number().int().positive().max(10000).nullable().optional(),
  scannerEnabled: z.boolean(),
  strictQrOnly: z.boolean(),
  adminContactPhone: z.string().trim().min(10).max(20),
});

const paymentUpsertSchema = z.object({
  action: z.literal("upsert_payment_account"),
  id: z.string().uuid().optional(),
  method: z.enum(["easypaisa", "jazzcash", "bank"]),
  label: z.string().trim().min(2).max(80),
  accountTitle: z.string().trim().min(2).max(80),
  accountNumber: z.string().trim().min(4).max(40),
  bankName: z.string().trim().max(80).nullable().optional(),
  iban: z.string().trim().max(40).nullable().optional(),
  instructions: z.string().trim().max(300).nullable().optional(),
  active: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(100).default(0),
});

const onlinePaymentConfigSchema = z.object({
  action: z.literal("update_online_payment_config"),
  jazzcashEnabled: z.boolean(),
  preferJazzcashOverEasypaisa: z.boolean(),
  noticeTitle: z.string().trim().min(2).max(100),
  noticeMessage: z.string().trim().min(4).max(320),
  jazzcashLabel: z.string().trim().min(2).max(60),
  jazzcashAccountTitle: z.string().trim().max(80),
  jazzcashAccountNumber: z.string().trim().max(40),
});

const paymentToggleSchema = z.object({
  action: z.literal("toggle_payment_account"),
  id: z.string().uuid(),
  active: z.boolean(),
});

const crPassesToggleSchema = z.object({
  action: z.literal("toggle_cr_passes"),
  enabled: z.boolean(),
});

const payloadSchema = z
  .discriminatedUnion("action", [
    eventSettingsSchema,
    paymentUpsertSchema,
    onlinePaymentConfigSchema,
    paymentToggleSchema,
    crPassesToggleSchema,
  ])
  .superRefine((val, ctx) => {
    if (val.action === "update_online_payment_config" && val.jazzcashEnabled) {
      if (val.jazzcashAccountTitle.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["jazzcashAccountTitle"],
          message: "JazzCash account title is required when JazzCash is enabled.",
        });
      }
      if (val.jazzcashAccountNumber.trim().length < 4) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["jazzcashAccountNumber"],
          message: "JazzCash account number is required when JazzCash is enabled.",
        });
      }
    }
  });

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi({ superAdminOnly: true });
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = payloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid settings payload." },
      { status: 400 }
    );
  }

  const admin = createSupabaseAdminClient();
  const data = parsed.data;

  if (data.action === "update_event") {
    const { data: current } = await admin
      .from("event_settings")
      .select("event_date, venue, doors_open_time, card_version")
      .eq("id", 1)
      .single();

    const nextDate = data.eventDate?.trim() || null;
    const nextVenue = data.venue?.trim() || null;
    const nextDoors = data.doorsOpenTime?.trim() || null;

    const cardContentChanged =
      current &&
      (current.event_date !== nextDate ||
        current.venue !== nextVenue ||
        current.doors_open_time !== nextDoors);

    const nextCardVersion = cardContentChanged
      ? (current?.card_version ?? 1) + 1
      : (current?.card_version ?? 1);

    const { error } = await admin
      .from("event_settings")
      .update({
        event_title: data.eventTitle,
        department_name: data.departmentName,
        event_date: nextDate,
        venue: nextVenue,
        doors_open_time: nextDoors,
        fee_amount: data.feeAmount,
        card_version: nextCardVersion,
        registration_open: data.registrationOpen,
        cash_submissions_open: data.cashSubmissionsOpen,
        ...(typeof data.crPassesEnabled === "boolean"
          ? { cr_passes_enabled: data.crPassesEnabled }
          : {}),
        registration_deadline: data.registrationDeadline?.trim() || null,
        max_seats: data.maxSeats ?? null,
        scanner_enabled: data.scannerEnabled,
        strict_qr_only: data.strictQrOnly,
        admin_contact_phone: data.adminContactPhone,
      })
      .eq("id", 1);

    if (error) {
      return NextResponse.json(
        { error: "Failed to save event settings." },
        { status: 500 }
      );
    }

    if (typeof data.crApplicationsOpen === "boolean") {
      await setCrApplicationsOpen(data.crApplicationsOpen, auth.userId);
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: "UPDATE_EVENT_SETTINGS",
      meta: {
        feeAmount: data.feeAmount,
        cardVersion: nextCardVersion,
        cardContentChanged: Boolean(cardContentChanged),
        crApplicationsOpen: data.crApplicationsOpen,
      },
    });

    return NextResponse.json({
      ok: true,
      cardVersion: nextCardVersion,
      cardContentChanged: Boolean(cardContentChanged),
    });
  }

  if (data.action === "toggle_cr_passes") {
    const { error } = await admin
      .from("event_settings")
      .update({ cr_passes_enabled: data.enabled })
      .eq("id", 1);

    if (error) {
      return NextResponse.json(
        { error: "Failed to update CR pass release status." },
        { status: 500 }
      );
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: "TOGGLE_CR_PASSES",
      meta: { enabled: data.enabled },
    });

    return NextResponse.json({ ok: true, enabled: data.enabled });
  }

  // Payment accounts require super_admin
  if (auth.profile.role !== "super_admin") {
    return NextResponse.json(
      { error: "Only super_admin can modify payment accounts." },
      { status: 403 }
    );
  }

  if (data.action === "update_online_payment_config") {
    const savedConfig = await saveOnlinePaymentConfig(
      {
        jazzcashEnabled: data.jazzcashEnabled,
        preferJazzcashOverEasypaisa: data.preferJazzcashOverEasypaisa,
        noticeTitle: data.noticeTitle,
        noticeMessage: data.noticeMessage,
        jazzcashLabel: data.jazzcashLabel,
        jazzcashAccountTitle: data.jazzcashAccountTitle,
        jazzcashAccountNumber: data.jazzcashAccountNumber,
      },
      auth.userId
    );
    revalidatePath("/");
    revalidatePath("/cr");
    revalidatePath("/cr/status");
    revalidatePath("/admin/settings");
    return NextResponse.json({ ok: true, paymentConfig: savedConfig });
  }

  if (data.action === "upsert_payment_account") {
    const rowPayload = {
      method: data.method,
      label: data.label,
      account_title: data.accountTitle,
      account_number: data.accountNumber,
      bank_name: data.bankName?.trim() || null,
      iban: data.iban?.trim() || null,
      instructions: data.instructions?.trim() || null,
      active: data.active,
      sort_order: data.sortOrder,
      updated_by: auth.userId,
      updated_at: new Date().toISOString(),
    };

    const query = data.id
      ? admin
          .from("payment_accounts")
          .update(rowPayload)
          .eq("id", data.id)
          .select("*")
          .single()
      : admin.from("payment_accounts").insert(rowPayload).select("*").single();

    const { data: saved, error } = await query;
    if (error || !saved) {
      const errMsg = `${error?.message ?? ""} ${error?.code ?? ""}`;
      if (
        data.method === "jazzcash" &&
        (error?.code === "22P02" ||
          error?.code === "23514" ||
          /pay_method|check|enum/i.test(errMsg))
      ) {
        const currentCfg = await getOnlinePaymentConfig();
        const savedConfig = await saveOnlinePaymentConfig(
          {
            ...currentCfg,
            jazzcashEnabled: data.active,
            jazzcashLabel: data.label,
            jazzcashAccountTitle: data.accountTitle,
            jazzcashAccountNumber: data.accountNumber,
            noticeMessage: data.instructions?.trim() || currentCfg.noticeMessage,
          },
          auth.userId
        );
        revalidatePath("/");
        revalidatePath("/cr");
        revalidatePath("/cr/status");
        revalidatePath("/admin/settings");
        return NextResponse.json({
          ok: true,
          savedViaConfigFallback: true,
          paymentConfig: savedConfig,
        });
      }

      return NextResponse.json(
        { error: "Failed to save payment account." },
        { status: 500 }
      );
    }

    await writeAuditLog({
      staffId: auth.userId,
      action: data.id ? "UPDATE_PAYMENT_ACCOUNT" : "CREATE_PAYMENT_ACCOUNT",
      targetId: saved.id,
      meta: { label: saved.label, method: saved.method, active: saved.active },
    });

    revalidatePath("/");
    revalidatePath("/cr");
    revalidatePath("/cr/status");
    revalidatePath("/admin/settings");

    return NextResponse.json({ ok: true, account: saved });
  }

  const { error } = await admin
    .from("payment_accounts")
    .update({
      active: data.active,
      updated_by: auth.userId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", data.id);

  if (error) {
    return NextResponse.json(
      { error: "Failed to update payment account status." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    staffId: auth.userId,
    action: "TOGGLE_PAYMENT_ACCOUNT",
    targetId: data.id,
    meta: { active: data.active },
  });

  return NextResponse.json({ ok: true });
}
