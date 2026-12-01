import type { Metadata } from "next";
import type { ReactNode } from "react";
import { requireStaffPage } from "@/lib/auth/staff";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { AdminShell } from "@/components/admin/AdminShell";

export const metadata: Metadata = {
  title: "Admin Console | AWKUM CS Party 2026",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = createSupabaseAdminClient();
  const [profile, { count: pendingTransferCount }] = await Promise.all([
    requireStaffPage(["admin", "super_admin"]),
    admin
      .from("cr_transfers")
      .select("*", { count: "exact", head: true })
      .eq("status", "pending"),
  ]);

  return (
    <AdminShell
      profile={profile}
      pendingTransferCount={pendingTransferCount ?? 0}
    >
      {children}
    </AdminShell>
  );
}
