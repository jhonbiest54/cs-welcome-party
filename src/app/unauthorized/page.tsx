import Link from "next/link";
import { ShieldX, ArrowLeft } from "lucide-react";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { checkStaffSession } from "@/lib/auth/staff";

export const dynamic = "force-dynamic";

const REASON_COPY: Record<string, { title: string; detail: string }> = {
  not_allowlisted: {
    title: "Access Not Approved",
    detail:
      "Your account is not currently registered as an active CR or GR. Please use the application link provided by your department organizer.",
  },
  inactive: {
    title: "Staff Access Revoked",
    detail:
      "Your staff account has been deactivated in the database. Access is revoked immediately across all portals.",
  },
  unverified_email: {
    title: "Unverified Email",
    detail:
      "Your email address could not be verified. Please sign in with a verified account.",
  },
  no_profile: {
    title: "Unprovisioned Staff Account",
    detail:
      "No active staff profile exists for your account in Postgres. Only provisioned staff members may enter protected portals.",
  },
  forbidden: {
    title: "Portal Role Restriction",
    detail:
      "Your staff role does not have permission to open this portal.",
  },
  oauth_failed: {
    title: "Sign-In Failed",
    detail:
      "Unable to complete authentication. Please return and try again.",
  },
};

export default async function UnauthorizedPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const [{ reason }, session] = await Promise.all([
    searchParams,
    checkStaffSession({
      requireAdminAal2: false,
      allowCrWaitlistStatus: true,
    }).catch(() => null),
  ]);
  const info = REASON_COPY[reason ?? ""] ?? {
    title: "Access Denied",
    detail:
      "You do not have permission to view this area. Please sign in with an authorized account.",
  };

  return (
    <main className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-rose-200 bg-white p-6 sm:p-8 shadow-xl space-y-5">
        <div className="h-12 w-12 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600">
          <ShieldX className="h-6 w-6" />
        </div>
        <div className="space-y-2">
          <span className="font-mono-code text-[11px] uppercase tracking-widest text-rose-600 font-semibold">
            Security Gate · {reason ?? "denied"}
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            {info.title}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">{info.detail}</p>
          {session && session.ok && (
            <div className="mt-2 rounded-xl border border-[#e7dfd4] bg-[#faf8f5] px-3 py-2 text-xs text-slate-700">
              Signed in as{" "}
              <strong className="text-slate-900">
                {session.profile.full_name}
              </strong>{" "}
              ({session.email}) · Role:{" "}
              <span className="font-mono-code font-bold uppercase text-orange-700">
                {session.profile.role}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <Link
            href="/login"
            className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
          >
            My Portal
          </Link>
          <Link
            href="/"
            className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-[#dfd7cb] hover:border-slate-400 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Home
          </Link>
          <div className="flex-1">
            <LogoutButton
              redirectTo="/login"
              label="Sign Out"
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#dfd7cb] hover:border-slate-400 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:text-slate-900"
            />
          </div>
        </div>
      </div>
    </main>
  );
}
