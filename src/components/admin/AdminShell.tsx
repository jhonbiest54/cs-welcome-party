"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { m } from "framer-motion";
import {
  Banknote,
  ClipboardList,
  Download,
  LayoutDashboard,
  QrCode,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { ToastProvider } from "@/components/ui";
import { LogoutButton } from "@/components/auth/LogoutButton";
import type { StaffProfile } from "@/lib/auth/staff";

export function AdminShell({
  profile,
  children,
}: {
  profile: StaffProfile;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const isSuperAdmin = profile.role === "super_admin";

  useEffect(() => {
    document.documentElement.classList.add("no-scrollbar");
    document.body.classList.add("no-scrollbar");
    return () => {
      document.documentElement.classList.remove("no-scrollbar");
      document.body.classList.remove("no-scrollbar");
    };
  }, []);

  const navItems = [
    {
      href: "/admin",
      label: "Home",
      fullLabel: "Dashboard",
      icon: LayoutDashboard,
      exact: true,
    },
    {
      href: "/admin/registrations",
      label: "Queue",
      fullLabel: "Registrations",
      icon: ClipboardList,
    },
    {
      href: "/admin/cash",
      label: "Cash",
      fullLabel: "Cash Ledger",
      icon: Banknote,
    },
    {
      href: "/admin/scans",
      label: "Scans",
      fullLabel: "Gate Scans",
      icon: QrCode,
    },
    {
      href: "/admin/staff",
      label: isSuperAdmin ? "Staff" : "CR Accounts",
      fullLabel: isSuperAdmin ? "Staff & CRs" : "CR Accounts",
      icon: Users,
    },
    { href: "/admin/settings", label: "Settings", icon: Settings },
  ];

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <MotionProvider>
      <ToastProvider>
        <div className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900">
          {/* Mobile Top Header */}
          <header className="lg:hidden sticky top-0 z-30 border-b border-[#e7dfd4] bg-white/95 backdrop-blur-md px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 font-mono-code text-[10px] font-bold uppercase text-orange-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                {profile.role.toUpperCase()} · AAL2
              </span>
              <p className="text-sm font-extrabold text-slate-900 truncate">
                {profile.full_name}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href="/api/admin/export"
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3 text-xs font-semibold text-orange-800 transition-transform active:scale-[0.97]"
              >
                <Download className="h-3.5 w-3.5" />
                Excel
              </a>
              <LogoutButton
                redirectTo="/login"
                label="Sign out"
                iconOnly
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-[#dfd7cb] bg-white text-slate-700 transition-transform active:scale-[0.97]"
              />
            </div>
          </header>

          <div className="mx-auto max-w-[1440px] lg:grid lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-6 lg:px-6 lg:py-6">
            {/* Desktop Left Sidebar */}
            <aside className="hidden lg:flex lg:flex-col lg:sticky lg:top-6 lg:h-[calc(100dvh-3rem)] rounded-3xl border border-[#e7dfd4] bg-white p-5 shadow-sm">
              <div className="space-y-1 pb-5 border-b border-[#ede4d8]">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 font-mono-code text-[10px] font-bold text-orange-700">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {profile.role.toUpperCase()} · AAL2
                </span>
                <h2 className="text-base font-extrabold text-slate-900 pt-1">
                  AWKUM CS Admin
                </h2>
                <p className="text-xs text-slate-500 truncate">{profile.email}</p>
              </div>

              <nav className="flex-1 py-4 space-y-1.5" aria-label="Admin navigation">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href, item.exact);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      prefetch={true}
                      className={`relative min-h-[44px] flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors active:scale-[0.98] ${
                        active
                          ? "text-white"
                          : "text-slate-700 hover:bg-orange-50/70 hover:text-orange-700"
                      }`}
                    >
                      {active && (
                        <m.span
                          layoutId="admin-sidebar-active-pill"
                          transition={{
                            type: "spring",
                            stiffness: 420,
                            damping: 32,
                          }}
                          className="absolute inset-0 rounded-xl bg-orange-600 shadow-sm"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-3 min-w-0">
                        <Icon className="h-4 w-4 shrink-0" />
                        {"fullLabel" in item && item.fullLabel
                          ? item.fullLabel
                          : item.label}
                      </span>
                    </Link>
                  );
                })}

                <a
                  href="/api/admin/export"
                  className="min-h-[44px] flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700 transition-colors active:scale-[0.98]"
                >
                  <Download className="h-4 w-4 shrink-0" />
                  Export Excel (.xlsx)
                </a>
              </nav>

              <div className="pt-4 border-t border-[#ede4d8]">
                <LogoutButton
                  redirectTo="/login"
                  label="Sign Out"
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#dfd7cb] hover:border-slate-400 px-3.5 text-sm font-semibold text-slate-700 transition-all active:scale-[0.98]"
                />
              </div>
            </aside>

            {/* Main Content with smooth route transition */}
            <main className="px-4 sm:px-6 lg:px-0 pt-5 lg:pt-0 pb-24 lg:pb-8 min-w-0">
              <m.div
                key={pathname}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
              >
                {children}
              </m.div>
            </main>
          </div>

          {/* Mobile Bottom Tab Bar */}
          <nav
            aria-label="Mobile admin navigation"
            className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[#e7dfd4] bg-white/95 backdrop-blur-md px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))]"
          >
            <div className="grid grid-flow-col auto-cols-fr gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href, item.exact);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={true}
                    className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-semibold transition-colors active:scale-[0.96] ${
                      active ? "text-orange-700" : "text-slate-600"
                    }`}
                  >
                    {active && (
                      <m.span
                        layoutId="admin-mobile-active-pill"
                        transition={{
                          type: "spring",
                          stiffness: 420,
                          damping: 32,
                        }}
                        className="absolute inset-0 rounded-xl bg-orange-50 border border-orange-200/70"
                      />
                    )}
                    <span className="relative z-10 flex flex-col items-center justify-center gap-0.5 max-w-full">
                      <Icon className="h-4 w-4" />
                      <span className="truncate max-w-full">{item.label}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      </ToastProvider>
    </MotionProvider>
  );
}
