import type { Metadata } from "next";
import type { ReactNode } from "react";
import { requireStaffPage } from "@/lib/auth/staff";
import { AdminShell } from "@/components/admin/AdminShell";

export const metadata: Metadata = {
  title: "Admin Console | AWKUM CS Party 2026",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const profile = await requireStaffPage(["admin", "super_admin"]);
  return <AdminShell profile={profile}>{children}</AdminShell>;
}
