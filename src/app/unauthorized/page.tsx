import Link from "next/link";
import { ShieldX, ArrowLeft, LogOut } from "lucide-react";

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
  const { reason } = await searchParams;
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
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <Link
            href="/"
            className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Return Home
          </Link>
          <form action="/api/auth/logout" method="POST" className="flex-1">
            <button
              type="submit"
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#dfd7cb] hover:border-slate-400 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:text-slate-900 transition-colors cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
