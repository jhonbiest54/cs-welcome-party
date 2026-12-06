"use client";

import { useEffect, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { m } from "framer-motion";
import {
  Activity,
  Banknote,
  Bot,
  ClipboardList,
  Download,
  LayoutDashboard,
  Megaphone,
  QrCode,
  RefreshCw,
  Settings,
  ShieldCheck,
  Users,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { ToastProvider } from "@/components/ui";
import { clearStuckModalScrollLock } from "@/components/ui/Modal";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { AiCopilotDrawer } from "@/components/ai/AiCopilotDrawer";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { safeRandomId } from "@/lib/client/safe-id";
import type { StaffProfile } from "@/lib/auth/staff";

export function AdminShell({
  profile,
  pendingTransferCount = 0,
  children,
}: {
  profile: StaffProfile;
  pendingTransferCount?: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const isSuperAdmin = profile.role === "super_admin";
  const [refreshing, startRefreshTransition] = useTransition();

  function handleAdminRefresh() {
    window.dispatchEvent(new CustomEvent("awkum-sync-notifications"));
    startRefreshTransition(() => {
      router.refresh();
    });
  }

  useEffect(() => {
    document.documentElement.classList.add("no-scrollbar");
    document.body.classList.add("no-scrollbar");
    return () => {
      document.documentElement.classList.remove("no-scrollbar");
      document.body.classList.remove("no-scrollbar");
      clearStuckModalScrollLock();
    };
  }, []);

  useEffect(() => {
    clearStuckModalScrollLock();
  }, [pathname]);

  // Instant Supabase Realtime sync for new CR payment requests & student registrations
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();

    async function safeRefresh() {
      const { data } = await supabase.auth.getSession();
      const activeUserId = data.session?.user?.id;
      if (activeUserId && activeUserId !== profile.user_id) {
        // Another tab switched accounts (e.g. CR/Scanner test tab);
        // route cleanly to /login instead of triggering a forbidden bounce.
        window.location.assign("/login");
        return;
      }
      router.refresh();
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void safeRefresh();
      }, 250);
    };

    const channel = supabase
      .channel(`admin-live-updates-${safeRandomId()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cr_transfers" },
        scheduleRefresh
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "registrations" },
        scheduleRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "audit_log",
          filter: "action=eq.CR_DIRECT_MESSAGE_SEEN",
        },
        scheduleRefresh
      )
      .subscribe();

    const onFocus = () => {
      scheduleRefresh();
    };
    window.addEventListener("focus", onFocus);

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      supabase.removeChannel(channel);
    };
  }, [router, profile.user_id]);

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
      badge: pendingTransferCount > 0 ? pendingTransferCount : undefined,
    },
    {
      href: "/admin/scans",
      label: "Scans",
      fullLabel: "Gate Scans",
      icon: QrCode,
    },
    {
      href: "/admin/staff",
      label: isSuperAdmin ? "Staff" : "CR/GR",
      fullLabel: isSuperAdmin ? "Staff & CR/GR" : "CR & GR Accounts",
      icon: Users,
    },
    {
      href: "/admin/announcements",
      label: "Notices",
      fullLabel: "Announcements",
      icon: Megaphone,
    },
    ...(isSuperAdmin
      ? [
          {
            href: "/admin/ai-logs",
            label: "AI Logs",
            fullLabel: "AI Chat Archive",
            icon: Bot,
          },
          {
            href: "/admin/activity",
            label: "Activity",
            fullLabel: "Change Log",
            icon: Activity,
          },
          { href: "/admin/settings", label: "Config", fullLabel: "Settings", icon: Settings },
        ]
      : []),
  ];

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <MotionProvider>
      <ToastProvider>
        <div className="min-h-screen w-full overflow-x-clip bg-[#faf8f5] text-slate-900">
          {/* Mobile Top Header */}
          <header className="lg:hidden sticky top-0 z-30 border-b border-[#e7dfd4] bg-white px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 font-mono-code text-[10px] font-bold uppercase text-orange-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                {profile.role.toUpperCase()}
              </span>
              <p className="text-sm font-extrabold text-slate-900 truncate">
                {profile.full_name}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <NotificationBell userId={profile.user_id} audience="admin" />
              <button
                type="button"
                onClick={handleAdminRefresh}
                aria-label="Refresh Admin Data"
                title="Refresh Admin Data"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300 transition-transform active:scale-[0.97] cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin text-orange-600" : ""}`} />
              </button>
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
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 font-mono-code text-[10px] font-bold text-orange-700">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {profile.role.toUpperCase()}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <NotificationBell userId={profile.user_id} audience="admin" />
                    <button
                      type="button"
                      onClick={handleAdminRefresh}
                      aria-label="Refresh Admin Data"
                      title="Refresh live data"
                      className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-[#dfd7cb] bg-white text-slate-600 hover:border-orange-300 hover:text-orange-700 cursor-pointer"
                    >
                      <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin text-orange-600" : ""}`} />
                    </button>
                  </div>
                </div>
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
                      <span className="relative z-10 flex items-center justify-between gap-2 w-full min-w-0">
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className="h-4 w-4 shrink-0" />
                          {"fullLabel" in item && item.fullLabel
                            ? item.fullLabel
                            : item.label}
                        </span>
                        {"badge" in item && item.badge ? (
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono-code text-[10px] font-extrabold shrink-0 ${
                              active
                                ? "bg-white text-orange-700"
                                : "bg-orange-600 text-white"
                            }`}
                          >
                            {item.badge}
                          </span>
                        ) : null}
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

            {/* Main Content */}
            <main className="relative z-10 overflow-x-clip px-4 sm:px-6 lg:px-0 pt-5 lg:pt-0 pb-40 lg:pb-12 min-w-0">
              {children}
            </main>
          </div>

          {/* Mobile Bottom Tab Bar — fitted cleanly on screen, never slides horizontally */}
          <nav
            aria-label="Mobile admin navigation"
            className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#e7dfd4] bg-white px-1 pt-1 pb-[calc(0.35rem+env(safe-area-inset-bottom))] overflow-hidden"
          >
            <div
              className="grid w-full gap-0 overflow-hidden"
              style={{
                gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))`,
              }}
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href, item.exact);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={true}
                    className={`relative min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 py-1 text-[9.5px] leading-tight font-semibold tracking-tight overflow-hidden ${
                      active
                        ? "bg-orange-50 border border-orange-200/80 text-orange-700"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <span className="relative z-10 flex flex-col items-center justify-center gap-0.5 max-w-full">
                      <span className="relative">
                        <Icon className="h-4 w-4" />
                        {"badge" in item && item.badge ? (
                          <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 rounded-full bg-orange-600 text-white font-mono-code text-[9px] font-extrabold flex items-center justify-center px-1">
                            {item.badge}
                          </span>
                        ) : null}
                      </span>
                      <span className="truncate max-w-full">{item.label}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </nav>

          <AiCopilotDrawer
            roleScope="admin"
            title={
              profile.role === "super_admin"
                ? "Super Admin AI Assistant"
                : "Admin AI Assistant"
            }
            subtitle="AWKUM CS Welcome & Farewell Party"
            staffName={profile.full_name}
            staffRole={profile.role === "super_admin" ? "super_admin" : "admin"}
            starterChips={[
              "Summarize today's collections and pending approvals",
              "Which CRs/GRs have the highest pending dues right now?",
              "List settlements waiting longest for verification",
            ]}
            bottomOffsetClass="bottom-[4.25rem] right-3 lg:bottom-6 lg:right-6"
          />
        </div>
      </ToastProvider>
    </MotionProvider>
  );
}
