"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ShieldCheck,
  KeyRound,
  Mail,
  Eye,
  EyeOff,
  ArrowRight,
  Lock,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { BlurReveal } from "@/components/ui/motion-kit";

export function LoginPortal() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        next?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Unable to sign in.");
        return;
      }
      window.location.assign(data.next ?? "/admin");
    } catch {
      setError("Network error while signing in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <MotionProvider>
      <main className="relative min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 flex items-center justify-center px-4 py-6 sm:py-8 sm:px-6 lg:px-10">
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 overflow-hidden"
        >
          <div className="absolute -top-32 left-1/2 -translate-x-1/2 h-80 w-[34rem] rounded-full bg-orange-400/15 blur-[120px]" />
        </div>

        <BlurReveal className="relative z-10 w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-3xl border border-[#e7dfd4] bg-white shadow-xl overflow-hidden">
          {/* Brand & Info Panel (shown below login form on mobile, left on desktop) */}
          <div className="order-2 lg:order-1 lg:col-span-5 flex flex-col justify-between p-6 sm:p-8 border-t lg:border-t-0 lg:border-r border-[#ece4d9] bg-[#f4efe8]/75">
            <div className="space-y-4">
              <div className="hidden lg:flex items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-white p-1.5 shadow-sm ring-1 ring-orange-200 flex items-center justify-center shrink-0">
                  <Image
                    src="/images/brand/cs-awkum-badge.webp"
                    alt="AWKUM Computer Science Department Logo"
                    width={40}
                    height={40}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-orange-700 uppercase">
                    <Lock className="h-3 w-3" />
                    CS Portal
                  </span>
                  <p className="text-xs text-slate-500 mt-1">
                    Department of Computer Science · AWKUM
                  </p>
                </div>
              </div>

              <div>
                <h2 className="text-lg lg:text-2xl font-bold tracking-tight text-slate-900 leading-tight">
                  AWKUM CS Event Portal
                </h2>
                <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Sign in with your assigned department account to access your
                  CR Desk, Gate Scanner, or Admin Dashboard.
                </p>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-[#e5ddd1] space-y-2.5 text-xs text-slate-600">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-orange-600 shrink-0" />
                <span>Protected role-based access for department staff</span>
              </div>
              <div className="flex items-center gap-2.5">
                <KeyRound className="h-4 w-4 text-orange-600 shrink-0" />
                <span>Automatic redirect to your assigned workspace</span>
              </div>
              <div className="pt-2">
                <Link
                  href="/"
                  className="animated-underline text-orange-600 font-semibold"
                >
                  ← Back to Home
                </Link>
              </div>
            </div>
          </div>

          {/* Login Form Panel (shown FIRST on mobile, right on desktop) */}
          <div className="order-1 lg:order-2 lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
            {/* Compact Mobile Header */}
            <div className="flex lg:hidden items-center gap-3 pb-5 mb-5 border-b border-[#efe8dc]">
              <div className="h-11 w-11 rounded-2xl bg-[#faf8f5] p-1.5 ring-1 ring-orange-200 flex items-center justify-center shrink-0">
                <Image
                  src="/images/brand/cs-awkum-badge.webp"
                  alt="AWKUM Computer Science Department Logo"
                  width={36}
                  height={36}
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="font-mono-code text-[10px] font-bold uppercase tracking-wider text-orange-600">
                  AWKUM CS · 2026
                </p>
                <p className="text-sm font-extrabold text-slate-900 truncate">
                  AWKUM CS Event Portal
                </p>
              </div>
            </div>

            <div className="space-y-1">
              <span className="font-mono-code text-xs uppercase tracking-wider text-orange-600 font-semibold">
                Account Sign In
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                Sign in to your account
              </h1>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              >
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handlePasswordLogin} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="staff-email"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="staff-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@awkum-cs.pk"
                    className="w-full min-h-[48px] rounded-xl border border-[#dfd7cb] bg-white pl-10 pr-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="staff-password"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Password
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="staff-password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full min-h-[48px] rounded-xl border border-[#dfd7cb] bg-white pl-10 pr-12 text-base text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-60 px-5 py-3 text-base font-semibold text-white shadow-sm shadow-orange-600/20 transition-all active:scale-[0.97] cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  <>
                    Sign In
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-1">
                <span>Need a CR account?</span>
                <Link
                  href="/cr/apply"
                  className="font-semibold text-orange-700 hover:underline"
                >
                  Apply as CR →
                </Link>
              </div>
            </form>
          </div>
        </BlurReveal>
      </main>
    </MotionProvider>
  );
}
