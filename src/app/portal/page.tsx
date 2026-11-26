import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { ShieldCheck, UserPlus, LogIn, Lock, ArrowRight } from "lucide-react";

export const metadata: Metadata = {
  title: "Staff & CR/GR Portal Directory | AWKUM CS Party 2026",
  robots: { index: false, follow: false },
};

export default function HiddenPortalDirectoryPage() {
  const portals = [
    {
      href: "/cr/apply",
      title: "CR / GR Application (Waitlist)",
      desc: "New Class or Girls Representatives apply here to enter the manual approval waiting list.",
      icon: UserPlus,
    },
    {
      href: "/cr/login",
      title: "CR / GR Sign In",
      desc: "Check waiting list status, pay your own party fee, or open your Cash Desk.",
      icon: LogIn,
    },
    {
      href: "/login",
      title: "Admin & Gate Scanner Sign In",
      desc: "Staff sign-in for Admins (TOTP 2FA required) and Gate Scanners.",
      icon: Lock,
    },
  ];

  return (
    <main className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-xl rounded-3xl border border-[#e7dfd4] bg-white p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-2xl bg-white p-1.5 ring-1 ring-orange-200 flex items-center justify-center shrink-0">
            <Image
              src="/images/brand/cs-awkum-badge.webp"
              alt="AWKUM CS Department Logo"
              width={36}
              height={36}
              className="h-full w-full object-contain"
            />
          </div>
          <div>
            <span className="inline-flex items-center gap-1.5 font-mono-code text-[11px] font-bold uppercase tracking-wider text-orange-700">
              <ShieldCheck className="h-3.5 w-3.5" />
              Unlisted Access Directory
            </span>
            <h1 className="text-xl font-extrabold text-slate-900">
              AWKUM CS Staff &amp; CR/GR Portals
            </h1>
          </div>
        </div>

        <div className="space-y-3">
          {portals.map((p) => {
            const Icon = p.icon;
            return (
              <Link
                key={p.href}
                href={p.href}
                className="flex items-center justify-between gap-4 rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] hover:border-orange-400 hover:bg-orange-50/40 p-4 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm text-slate-900">{p.title}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{p.desc}</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-orange-600 shrink-0" />
              </Link>
            );
          })}
        </div>
      </div>
    </main>
  );
}
