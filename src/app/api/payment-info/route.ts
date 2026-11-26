import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const admin = createSupabaseAdminClient();
    const [{ data: settings, error: sErr }, { data: accounts, error: aErr }] =
      await Promise.all([
        admin
          .from("event_settings")
          .select(
            "fee_amount, registration_open, registration_deadline, max_seats, event_title"
          )
          .eq("id", 1)
          .maybeSingle(),
        admin
          .from("payment_accounts")
          .select(
            "id, method, label, account_title, account_number, bank_name, iban, instructions, sort_order"
          )
          .eq("active", true)
          .order("sort_order", { ascending: true }),
      ]);

    if (sErr || aErr || !settings) {
      return NextResponse.json(
        { error: "Unable to load payment configuration." },
        { status: 500 }
      );
    }

    let seatsRemaining: number | null = null;
    if (settings.max_seats !== null) {
      const { count } = await admin
        .from("registrations")
        .select("id", { count: "exact", head: true })
        .neq("status", "rejected");
      seatsRemaining = Math.max(0, settings.max_seats - (count ?? 0));
    }

    const deadlinePassed =
      settings.registration_deadline !== null &&
      new Date(settings.registration_deadline).getTime() < Date.now();

    return NextResponse.json({
      eventTitle: settings.event_title,
      feeAmount: settings.fee_amount,
      registrationOpen:
        settings.registration_open &&
        !deadlinePassed &&
        (seatsRemaining === null || seatsRemaining > 0),
      registrationDeadline: settings.registration_deadline,
      seatsRemaining,
      accounts: accounts ?? [],
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to fetch payment information." },
      { status: 500 }
    );
  }
}
