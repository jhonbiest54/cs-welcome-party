import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  RegistrationWizard,
  type InitialPaymentConfig,
} from "@/components/register/RegistrationWizard";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  let initialConfig: InitialPaymentConfig = {
    eventTitle: "Welcome & Farewell Party",
    feeAmount: 2000,
    registrationOpen: true,
    accounts: [],
  };

  try {
    const admin = createSupabaseAdminClient();
    const [{ data: settings }, { data: accounts }] = await Promise.all([
      admin
        .from("event_settings")
        .select("event_title, fee_amount, registration_open, registration_deadline")
        .eq("id", 1)
        .maybeSingle(),
      admin
        .from("payment_accounts")
        .select(
          "id, method, label, account_title, account_number, bank_name, iban, instructions"
        )
        .eq("active", true)
        .order("sort_order", { ascending: true }),
    ]);

    if (settings) {
      const deadlinePassed =
        settings.registration_deadline !== null &&
        new Date(settings.registration_deadline).getTime() < Date.now();
      initialConfig = {
        eventTitle: settings.event_title,
        feeAmount: settings.fee_amount,
        registrationOpen: settings.registration_open && !deadlinePassed,
        accounts: accounts ?? [],
      };
    }
  } catch {
    // Client will re-fetch via GET /api/payment-info
  }

  return (
    <RegistrationWizard
      initialConfig={initialConfig}
      turnstileSiteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? ""}
    />
  );
}
