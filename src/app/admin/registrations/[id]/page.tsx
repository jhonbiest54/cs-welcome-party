import { notFound } from "next/navigation";
import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { RegistrationDetailClient } from "@/components/admin/RegistrationDetailClient";

export const dynamic = "force-dynamic";

export default async function AdminRegistrationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const profile = await requireStaffPage(["admin", "super_admin"]);
  const { id } = await params;
  const admin = createSupabaseAdminClient();

  const { data: reg, error } = await admin
    .from("registrations")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error || !reg) {
    notFound();
  }

  const [{ data: passRow }, { data: lastEditRow }, collectorRes, accountRes, photoSigned, receiptSigned] =
    await Promise.all([
      admin
        .from("passes")
        .select("card_path")
        .eq("registration_id", reg.id)
        .maybeSingle(),
      admin
        .from("audit_log")
        .select("at")
        .eq("action", "EDIT_STUDENT_RECORD")
        .eq("target_id", reg.id)
        .order("at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      reg.collected_by_staff_id
        ? admin
            .from("staff_profiles")
            .select("full_name")
            .eq("user_id", reg.collected_by_staff_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      reg.paid_to_account_id
        ? admin
            .from("payment_accounts")
            .select("label")
            .eq("id", reg.paid_to_account_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      reg.photo_path
        ? admin.storage.from("photos").createSignedUrl(reg.photo_path, 300)
        : Promise.resolve({ data: null }),
      reg.receipt_path
        ? admin.storage.from("receipts").createSignedUrl(reg.receipt_path, 300)
        : Promise.resolve({ data: null }),
    ]);

  const cardSigned = passRow?.card_path
    ? await admin.storage.from("cards").createSignedUrl(passRow.card_path, 300)
    : { data: null };

  let crPaymentVerified = true;
  if (reg.collected_by_staff_id && reg.status !== "approved") {
    const [{ data: handovers }, { data: approvedRegs }] = await Promise.all([
      admin
        .from("cr_transfers")
        .select("amount")
        .eq("cr_staff_id", reg.collected_by_staff_id)
        .eq("status", "approved"),
      admin
        .from("registrations")
        .select("amount")
        .eq("collected_by_staff_id", reg.collected_by_staff_id)
        .eq("status", "approved"),
    ]);
    const totalHandedOver = (handovers ?? []).reduce(
      (sum, h) => sum + (h.amount || 0),
      0
    );
    const alreadyApproved = (approvedRegs ?? []).reduce(
      (sum, r) => sum + (r.amount || 0),
      0
    );
    const availableCredit = Math.max(0, totalHandedOver - alreadyApproved);
    crPaymentVerified = availableCredit >= reg.amount;
  }

  return (
    <RegistrationDetailClient
      reg={reg}
      photoUrl={photoSigned.data?.signedUrl ?? null}
      receiptUrl={receiptSigned.data?.signedUrl ?? null}
      cardUrl={cardSigned.data?.signedUrl ?? null}
      collectorName={collectorRes.data?.full_name ?? null}
      accountLabel={accountRes.data?.label ?? null}
      crPaymentVerified={crPaymentVerified}
      isSuperAdmin={profile.role === "super_admin"}
      lastEditedAt={lastEditRow?.at ?? null}
    />
  );
}
