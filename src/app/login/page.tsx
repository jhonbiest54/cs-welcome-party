import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { checkStaffSession } from "@/lib/auth/staff";
import { LoginPortal } from "@/components/auth/LoginPortal";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await checkStaffSession({
    requireAdminAal2: false,
    allowCrWaitlistStatus: true,
  });

  if (session.ok) {
    if (session.profile.role === "cr" || session.profile.role === "gr") {
      if (
        session.profile.onboarding_status === "active" &&
        session.profile.active
      ) {
        redirect("/cr");
      }
      redirect("/cr/status");
    }
    if (session.profile.role === "scanner") {
      redirect("/scanner");
    }
    if (
      session.profile.role === "admin" ||
      session.profile.role === "super_admin"
    ) {
      redirect(session.aal === "aal2" ? "/admin" : "/auth/mfa");
    }
  }

  return <LoginPortal />;
}
