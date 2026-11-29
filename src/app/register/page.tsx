import Link from "next/link";
import { ArrowLeft, ShieldCheck, Search, LogIn } from "lucide-react";

export const metadata = {
  title: "Registration via CR | AWKUM CS Party 2026",
};

export default function RegisterDisabledPage() {
  return (
    <main className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg rounded-3xl border border-[#e7dfd4] bg-white p-6 sm:p-8 shadow-xl space-y-5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 font-mono-code text-xs font-semibold text-orange-700">
          <ShieldCheck className="h-3.5 w-3.5" />
          CR MANAGED REGISTRATION
        </span>

        <h1 className="text-2xl font-extrabold text-slate-900">
          Register Through Your Class CR
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          Public self-registration is closed. All student registrations are now
          submitted directly by your class{" "}
          <span className="font-semibold text-slate-900">CR</span> using your
          Full Name, Mobile Number, and CNIC.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <Link
            href="/status"
            className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 text-sm font-semibold text-white whitespace-nowrap"
          >
            <Search className="h-4 w-4" />
            Check Pass Status
          </Link>
          <Link
            href="/login"
            className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#dfd7cb] hover:border-orange-400 bg-white px-4 text-sm font-semibold text-slate-800 whitespace-nowrap"
          >
            <LogIn className="h-4 w-4 text-orange-600" />
            Portal Login
          </Link>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-orange-700 pt-1"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Home
        </Link>
      </div>
    </main>
  );
}
