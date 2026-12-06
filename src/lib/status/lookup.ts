import "server-only";
import QRCode from "qrcode";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { normalizePakPhone } from "@/lib/validation/upload";
import { processOverduePendingPaymentNotifications } from "@/lib/notifications/payment-reminders";
import type { Database } from "@/types/database";

type RegistrationRow = Database["public"]["Tables"]["registrations"]["Row"];

export const GENERIC_STATUS_ERROR =
  "No registration matched that Reg ID and mobile number. Please double-check both and try again.";

export function normalizeRegId(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9-]{6,32}$/.test(cleaned)) return null;
  return cleaned;
}

export async function findRegistrationByRegIdAndPhone(
  regIdRaw: string,
  phoneRaw: string
): Promise<RegistrationRow | null> {
  const regId = normalizeRegId(regIdRaw);
  const phone = normalizePakPhone(phoneRaw);
  if (!regId || !phone) return null;

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("registrations")
    .select("*")
    .eq("reg_id", regId)
    .eq("phone", phone)
    .maybeSingle();

  if (error || !data) return null;
  return data;
}

export interface PublicStatusPayload {
  regId: string;
  fullName: string;
  program: RegistrationRow["program"];
  semester: number;
  section: RegistrationRow["section"];
  payMethod: RegistrationRow["pay_method"];
  amount: number;
  trxId: string | null;
  payerName: string | null;
  payerRef: string | null;
  status: RegistrationRow["status"];
  rejectReason: string | null;
  hasPhoto: boolean;
  photoUrl: string | null;
  createdAt: string;
  verifiedAt: string | null;
  event: {
    title: string;
    departmentName: string;
    eventDate: string | null;
    venue: string | null;
    doorsOpenTime: string | null;
    adminContactPhone: string;
    passesEnabled: boolean;
  };
  pass: {
    issuedAt: string;
    checkedIn: boolean;
    checkedInAt: string | null;
    cardDownloadUrl: string | null;
    qrDataUrl: string;
    sigPreview: string;
  } | null;
}

export async function buildStatusPayload(
  reg: RegistrationRow
): Promise<PublicStatusPayload> {
  const admin = createSupabaseAdminClient();

  const [{ data: settings }, photoSigned] = await Promise.all([
    admin
      .from("event_settings")
      .select(
        "event_title, department_name, event_date, venue, doors_open_time, admin_contact_phone, cr_passes_enabled"
      )
      .eq("id", 1)
      .maybeSingle(),
    reg.photo_path
      ? admin.storage.from("photos").createSignedUrl(reg.photo_path, 300)
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (reg.status === "pending") {
    await processOverduePendingPaymentNotifications(
      reg.collected_by_staff_id
        ? { staffUserId: reg.collected_by_staff_id }
        : undefined
    ).catch(() => undefined);
  }

  const passesEnabled = Boolean(settings?.cr_passes_enabled);
  let passInfo: PublicStatusPayload["pass"] = null;

  if (reg.status === "approved" && passesEnabled) {
    const { data: passRow } = await admin
      .from("passes")
      .select(
        "pass_hash, card_path, checked_in, checked_in_at, issued_at, revoked"
      )
      .eq("registration_id", reg.id)
      .maybeSingle();

    if (passRow && !passRow.revoked) {
      let cardDownloadUrl: string | null = null;
      if (passRow.card_path) {
        const { data: cardSigned } = await admin.storage
          .from("cards")
          .createSignedUrl(passRow.card_path, 300, {
            download: `${reg.reg_id}.png`,
          });
        cardDownloadUrl = cardSigned?.signedUrl ?? null;
      }

      const qrDataUrl = await QRCode.toDataURL(passRow.pass_hash, {
        errorCorrectionLevel: "H",
        margin: 3,
        width: 240,
        color: {
          dark: "#0f172a",
          light: "#ffffff",
        },
      });

      const upperHash = passRow.pass_hash.toUpperCase();
      const sigPreview = `${upperHash.slice(0, 10)}...${upperHash.slice(-8)}`;

      passInfo = {
        issuedAt: passRow.issued_at,
        checkedIn: passRow.checked_in,
        checkedInAt: passRow.checked_in_at,
        cardDownloadUrl,
        qrDataUrl,
        sigPreview,
      };
    }
  }

  return {
    regId: reg.reg_id,
    fullName: reg.full_name,
    program: reg.program,
    semester: reg.semester,
    section: reg.section,
    payMethod: reg.pay_method,
    amount: reg.amount,
    trxId: reg.trx_id,
    payerName: reg.payer_name,
    payerRef: reg.payer_ref,
    status: reg.status,
    rejectReason: reg.reject_reason,
    hasPhoto: Boolean(reg.photo_path),
    photoUrl: photoSigned.data?.signedUrl ?? null,
    createdAt: reg.created_at,
    verifiedAt: reg.verified_at,
    event: {
      title: settings?.event_title ?? "CS Welcome & Farewell Party 2026",
      departmentName:
        settings?.department_name ?? "Department of Computer Science",
      eventDate: settings?.event_date ?? null,
      venue: settings?.venue ?? null,
      doorsOpenTime: settings?.doors_open_time ?? null,
      adminContactPhone: settings?.admin_contact_phone ?? "03341043109",
      passesEnabled,
    },
    pass: passInfo,
  };
}
