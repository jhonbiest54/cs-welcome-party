import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  buildPublicOnlinePaymentNotice,
  getOnlinePaymentConfig,
  mergeEffectivePaymentAccounts,
} from "@/lib/settings/payment-config";
import {
  LandingPage,
  type PublicEventInfo,
  type PublicPaymentTeaser,
} from "@/components/landing/LandingPage";

export const revalidate = 30;

function formatKarachiDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-PK", {
    timeZone: "Asia/Karachi",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export default async function HomePage() {
  let eventInfo: PublicEventInfo = {
    eventTitle: "Welcome & Farewell Party",
    departmentName: "DEPARTMENT OF COMPUTER SCIENCE",
    eventDateFormatted: null,
    venue: null,
    doorsOpenTime: null,
    feeAmount: 2000,
    registrationOpen: true,
    adminContactPhone: "03341043109",
  };

  let paymentAccounts: PublicPaymentTeaser[] = [
    {
      id: "default-ep",
      method: "easypaisa",
      label: "Easypaisa",
      accountTitle: "Zaid Ali",
      bankName: null,
    },
    {
      id: "default-bank",
      method: "bank",
      label: "UBL Bank",
      accountTitle: "Zaid Ali",
      bankName: "UBL Bank",
    },
  ];

  let onlinePaymentNotice = {
    enabled: false,
    preferJazzcash: false,
    title: "",
    message: "",
  };

  try {
    const admin = createSupabaseAdminClient();
    const [{ data: settings }, { data: accounts }, paymentConfig] = await Promise.all([
      admin
        .from("event_settings")
        .select(
          "event_title, department_name, event_date, venue, doors_open_time, fee_amount, registration_open, admin_contact_phone"
        )
        .eq("id", 1)
        .maybeSingle(),
      admin
        .from("payment_accounts")
        .select("id, method, label, account_title, account_number, bank_name, iban, instructions, sort_order")
        .eq("active", true)
        .order("sort_order", { ascending: true }),
      getOnlinePaymentConfig(),
    ]);

    onlinePaymentNotice = buildPublicOnlinePaymentNotice(paymentConfig);

    if (settings) {
      eventInfo = {
        eventTitle: settings.event_title,
        departmentName: settings.department_name,
        eventDateFormatted: formatKarachiDate(settings.event_date),
        venue: settings.venue,
        doorsOpenTime: settings.doors_open_time,
        feeAmount: settings.fee_amount,
        registrationOpen: settings.registration_open,
        adminContactPhone: settings.admin_contact_phone ?? "03341043109",
      };
    }

    const effectiveAccounts = mergeEffectivePaymentAccounts(
      accounts ?? [],
      paymentConfig
    );
    if (effectiveAccounts.length > 0) {
      paymentAccounts = effectiveAccounts.map((a) => ({
        id: a.id,
        method: a.method,
        label: a.label,
        accountTitle: a.account_title,
        accountNumber: a.account_number,
        bankName: a.bank_name,
        iban: a.iban,
      }));
    }
  } catch {
    // Fallback to safe defaults if DB is unreachable
  }

  return (
    <LandingPage
      eventInfo={eventInfo}
      paymentAccounts={paymentAccounts}
      onlinePaymentNotice={onlinePaymentNotice}
    />
  );
}
