import { redirect } from "next/navigation";
import { checkStaffSession } from "@/lib/auth/staff";
import { MfaChallenge } from "@/components/auth/MfaChallenge";

export const dynamic = "force-dynamic";

export default async function MfaPage() {
  const session = await checkStaffSession({
    allowedRoles: ["admin", "super_admin"],
    requireAdminAal2: false,
  });

  if (!session.ok) {
    if (session.code === "UNAUTHENTICATED") redirect("/login");
    redirect("/unauthorized?reason=forbidden");
  }

  if (session.aal === "aal2") {
    redirect("/admin");
  }

  return <MfaChallenge userEmail={session.email} />;
}
