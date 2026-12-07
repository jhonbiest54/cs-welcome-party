import { notFound } from "next/navigation";
import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CrDetailAdminClient } from "@/components/admin/CrDetailAdminClient";

export const dynamic = "force-dynamic";

export default async function AdminCrDetailPage({
  params,
}: {
  params: Promise<{ crId: string }>;
}) {
  const profile = await requireStaffPage(["admin", "super_admin"]);
  const isSuperAdmin = profile.role === "super_admin";
  const { crId } = await params;
  const admin = createSupabaseAdminClient();

  const [{ data: crProfile }, { data: students }, { data: handovers }] =
    await Promise.all([
      admin
        .from("staff_profiles")
        .select(
          "user_id, full_name, role, email, phone, assigned_program, assigned_semester, assigned_section, active"
        )
        .eq("user_id", crId)
        .in("role", ["cr", "gr"])
        .maybeSingle(),
      admin
        .from("registrations")
        .select(
          "id, reg_id, full_name, program, semester, section, phone, cnic, email, amount, status, reject_reason, created_at"
        )
        .eq("collected_by_staff_id", crId)
        .order("created_at", { ascending: false }),
      admin
        .from("cr_transfers")
        .select("amount")
        .eq("cr_staff_id", crId)
        .eq("status", "approved"),
    ]);

  if (!crProfile) {
    notFound();
  }

  const totalCollected = (students ?? [])
    .filter((s) => s.status !== "rejected")
    .reduce((sum, s) => sum + s.amount, 0);
  const totalApproved = (students ?? [])
    .filter((s) => s.status === "approved")
    .reduce((sum, s) => sum + s.amount, 0);
  const totalHandedOver = (handovers ?? []).reduce(
    (sum, h) => sum + h.amount,
    0
  );
  const availableCredit = Math.max(0, totalHandedOver - totalApproved);

  return (
    <CrDetailAdminClient
      cr={{
        userId: crProfile.user_id,
        fullName: crProfile.full_name,
        role: crProfile.role as "cr" | "gr",
        email: isSuperAdmin ? crProfile.email : "",
        phone: crProfile.phone,
        classLabel: `${(crProfile.assigned_program ?? "").toUpperCase()} · Sem ${crProfile.assigned_semester ?? ""} · Sec ${crProfile.assigned_section ?? ""}`,
        totalCollected,
        totalHandedOver,
        outstanding: Math.max(0, totalCollected - totalHandedOver),
        availableCredit,
      }}
      students={(students ?? []).map((s) => ({
        id: s.id,
        regId: s.reg_id,
        fullName: s.full_name,
        program: s.program,
        semester: s.semester,
        section: s.section,
        phone: s.phone,
        cnic: s.cnic,
        email: s.email,
        amount: s.amount,
        status: s.status,
        rejectReason: s.reject_reason,
        createdAt: s.created_at,
      }))}
    />
  );
}
