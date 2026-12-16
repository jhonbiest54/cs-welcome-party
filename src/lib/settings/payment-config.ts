import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/types/database";

export const AUDIT_PAYMENT_WALLET_CONFIG = "PAYMENT_WALLET_CONFIG";

export type PaymentAccountRow = Database["public"]["Tables"]["payment_accounts"]["Row"];

export interface OnlinePaymentConfig {
  jazzcashEnabled: boolean;
  preferJazzcashOverEasypaisa: boolean;
  noticeTitle: string;
  noticeMessage: string;
  jazzcashLabel: string;
  jazzcashAccountTitle: string;
  jazzcashAccountNumber: string;
  updatedAt?: string | null;
}

export interface PublicOnlinePaymentNotice {
  enabled: boolean;
  preferJazzcash: boolean;
  title: string;
  message: string;
}

export const DEFAULT_ONLINE_PAYMENT_CONFIG: OnlinePaymentConfig = {
  jazzcashEnabled: true,
  preferJazzcashOverEasypaisa: true,
  noticeTitle: "Transfer to JazzCash (Not EasyPaisa)",
  noticeMessage:
    "Please send online payments to JazzCash instead of EasyPaisa on this same number. Receipt upload & Transaction ID (TID) steps remain the same.",
  jazzcashLabel: "JazzCash",
  jazzcashAccountTitle: "Zaid Ali",
  jazzcashAccountNumber: "03068345586",
  updatedAt: null,
};

function cleanStr(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== "string") return fallback;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

function cleanAllowEmptyStr(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== "string") return fallback;
  return val.trim().slice(0, maxLen);
}

/**
 * Reads the persisted Online Payment & JazzCash Transition config from audit_log.
 * Zero-downtime safe: requires no extra columns on event_settings.
 */
export async function getOnlinePaymentConfig(): Promise<OnlinePaymentConfig> {
  try {
    const admin = createSupabaseAdminClient();
    const { data: latest } = await admin
      .from("audit_log")
      .select("at, meta")
      .eq("action", AUDIT_PAYMENT_WALLET_CONFIG)
      .order("at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!latest?.meta || typeof latest.meta !== "object") {
      return DEFAULT_ONLINE_PAYMENT_CONFIG;
    }

    const m = latest.meta as Record<string, unknown>;
    return {
      jazzcashEnabled:
        typeof m.jazzcashEnabled === "boolean"
          ? m.jazzcashEnabled
          : DEFAULT_ONLINE_PAYMENT_CONFIG.jazzcashEnabled,
      preferJazzcashOverEasypaisa:
        typeof m.preferJazzcashOverEasypaisa === "boolean"
          ? m.preferJazzcashOverEasypaisa
          : DEFAULT_ONLINE_PAYMENT_CONFIG.preferJazzcashOverEasypaisa,
      noticeTitle: cleanStr(m.noticeTitle, DEFAULT_ONLINE_PAYMENT_CONFIG.noticeTitle, 100),
      noticeMessage: cleanStr(m.noticeMessage, DEFAULT_ONLINE_PAYMENT_CONFIG.noticeMessage, 320),
      jazzcashLabel: cleanStr(m.jazzcashLabel, DEFAULT_ONLINE_PAYMENT_CONFIG.jazzcashLabel, 60),
      jazzcashAccountTitle: cleanAllowEmptyStr(
        m.jazzcashAccountTitle,
        DEFAULT_ONLINE_PAYMENT_CONFIG.jazzcashAccountTitle,
        80
      ),
      jazzcashAccountNumber: cleanAllowEmptyStr(
        m.jazzcashAccountNumber,
        DEFAULT_ONLINE_PAYMENT_CONFIG.jazzcashAccountNumber,
        40
      ),
      updatedAt: latest.at ?? null,
    };
  } catch {
    return DEFAULT_ONLINE_PAYMENT_CONFIG;
  }
}

export async function saveOnlinePaymentConfig(
  config: Omit<OnlinePaymentConfig, "updatedAt">,
  staffId: string
): Promise<OnlinePaymentConfig> {
  const admin = createSupabaseAdminClient();
  const now = new Date().toISOString();

  await admin.from("audit_log").insert({
    staff_id: staffId,
    action: AUDIT_PAYMENT_WALLET_CONFIG,
    meta: {
      jazzcashEnabled: config.jazzcashEnabled,
      preferJazzcashOverEasypaisa: config.preferJazzcashOverEasypaisa,
      noticeTitle: config.noticeTitle.trim(),
      noticeMessage: config.noticeMessage.trim(),
      jazzcashLabel: config.jazzcashLabel.trim(),
      jazzcashAccountTitle: config.jazzcashAccountTitle.trim(),
      jazzcashAccountNumber: config.jazzcashAccountNumber.trim(),
    },
  });

  // If a native jazzcash row exists in payment_accounts (migration 011 applied), keep it synced too
  try {
    const { data: existingJc } = await admin
      .from("payment_accounts")
      .select("id")
      .eq("method", "jazzcash")
      .order("sort_order", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (existingJc?.id) {
      await admin
        .from("payment_accounts")
        .update({
          label: config.jazzcashLabel.trim(),
          account_title: config.jazzcashAccountTitle.trim(),
          account_number: config.jazzcashAccountNumber.trim(),
          instructions: config.preferJazzcashOverEasypaisa
            ? config.noticeMessage.trim()
            : null,
          active: config.jazzcashEnabled,
          updated_by: staffId,
          updated_at: now,
        })
        .eq("id", existingJc.id);
    }
  } catch {
    // Migration 011 not yet applied; audit_log config serves as active source
  }

  return { ...config, updatedAt: now };
}

export function buildPublicOnlinePaymentNotice(
  config: OnlinePaymentConfig
): PublicOnlinePaymentNotice {
  return {
    enabled: config.preferJazzcashOverEasypaisa,
    preferJazzcash: config.preferJazzcashOverEasypaisa,
    title: config.noticeTitle,
    message: config.noticeMessage,
  };
}

/**
 * Merges DB payment_accounts with the Admin-configured JazzCash option so JazzCash
 * is always available on payer screens even before migration 011 runs on Supabase.
 */
export function mergeEffectivePaymentAccounts<
  T extends {
    id: string;
    method: "easypaisa" | "jazzcash" | "bank";
    label: string;
    account_title: string;
    account_number: string;
    bank_name: string | null;
    iban?: string | null;
    instructions?: string | null;
    sort_order?: number;
  },
>(dbAccounts: T[], config: OnlinePaymentConfig): T[] {
  const activeWithNumber = dbAccounts.filter(
    (a) => Boolean(a.account_number && a.account_number.trim().length > 0)
  );
  const hasNativeJazzcash = activeWithNumber.some((a) => a.method === "jazzcash");
  if (
    hasNativeJazzcash ||
    !config.jazzcashEnabled ||
    !config.jazzcashAccountNumber.trim()
  ) {
    return activeWithNumber;
  }

  const easypaisaBase = activeWithNumber.find((a) => a.method === "easypaisa");
  const fallbackId =
    easypaisaBase?.id ??
    activeWithNumber[0]?.id ??
    "00000000-0000-4000-8000-000000000001";

  const virtualJazzcash = {
    id: fallbackId,
    method: "jazzcash" as const,
    label: config.jazzcashLabel || "JazzCash",
    account_title:
      config.jazzcashAccountTitle.trim() ||
      easypaisaBase?.account_title ||
      "Zaid Ali",
    account_number: config.jazzcashAccountNumber.trim(),
    bank_name: null,
    iban: null,
    instructions: config.preferJazzcashOverEasypaisa
      ? config.noticeMessage
      : null,
    sort_order: 0,
  } as unknown as T;

  return config.preferJazzcashOverEasypaisa
    ? [virtualJazzcash, ...activeWithNumber]
    : [...activeWithNumber, virtualJazzcash];
}
