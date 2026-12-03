"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  Mail,
  KeyRound,
  Eye,
  EyeOff,
  ArrowRight,
  UserPlus,
  Phone,
  AlertCircle,
  Loader2,
  Clock,
  Wallet,
  ShieldCheck,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { BlobSelect, BlurReveal } from "@/components/ui/motion-kit";

export function CrLoginCard({
  adminContactPhone,
  crApplicationsOpen = false,
}: {
  adminContactPhone: string;
  crApplicationsOpen?: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "apply">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignIn(e: React.FormEvent) {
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
      router.push(data.next ?? "/cr/status");
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <MotionProvider>
      <main className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 flex items-center justify-center px-4 py-8 sm:px-6">
        <BlurReveal className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-3xl border border-[#e7dfd4] bg-white shadow-xl overflow-hidden">
          {/* Left CR/GR Portal Info */}
          <div className="lg:col-span-5 p-6 sm:p-8 border-b lg:border-b-0 lg:border-r border-[#ece4d9] flex flex-col justify-between space-y-6 bg-[#f4efe8]/80">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 rounded-2xl bg-white p-1 ring-1 ring-orange-200 shadow-xs flex items-center justify-center shrink-0">
                  <Image
                    src="/images/brand/cs-awkum-badge.webp"
                    alt="AWKUM CS Crest"
                    width={36}
                    height={36}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div>
                  <span className="font-mono-code text-[11px] uppercase tracking-wider text-orange-700 font-semibold">
                    Dedicated CR &amp; GR Portal
                  </span>
                  <h1 className="text-xl font-bold text-slate-900">
                    Cash Desk &amp; Waitlist
                  </h1>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Direct link portal for Class Representatives (CR) &amp; Girls
                Representatives (GR).
              </p>

              <div className="space-y-2.5 text-xs text-slate-700 pt-2">
                <div className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>New CR/GR applicants enter the Admin Waiting List</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Wallet className="h-4 w-4 text-orange-600 shrink-0" />
                  <span>After approval, pay your own party fee to unlock</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Collect classmates&apos; cash &amp; issue Reg IDs</span>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-[#e5ddd1] space-y-2 text-xs">
              <p className="text-slate-600 flex items-center gap-2">
                <Phone className="h-3.5 w-3.5 text-orange-600" />
                Manual Approval Admin:{" "}
                <a
                  href={`tel:${adminContactPhone}`}
                  className="font-mono-code text-orange-700 font-semibold hover:underline"
                >
                  {adminContactPhone}
                </a>
              </p>
              <Link
                href="/"
                className="animated-underline inline-block text-orange-600 font-semibold"
              >
                ← Back to Main Event Page
              </Link>
            </div>
          </div>

          {/* Right Switcher & Form */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center space-y-5">
            <BlobSelect
              fullWidth
              layoutId="cr-portal-mode"
              value={mode}
              onChange={(val) => {
                setMode(val);
                setError(null);
              }}
              options={[
                { value: "signin", label: "CR / GR Sign In" },
                { value: "apply", label: "New CR / GR Apply" },
              ]}
            />

            {mode === "signin" ? (
              <form onSubmit={handleSignIn} className="space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                  >
                    <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="cr-login-email"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id="cr-login-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="yourname@gmail.com"
                      className="w-full min-h-[48px] rounded-xl border border-[#dfd7cb] bg-white pl-10 pr-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="cr-login-password"
                    className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      id="cr-login-password"
                      type={showPassword ? "text" : "password"}
                      required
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
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-60 px-5 py-3 text-base font-semibold text-white shadow-sm shadow-orange-600/20 transition-colors cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Checking status...
                    </>
                  ) : (
                    <>
                      Sign In / Check Waitlist Status
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
            ) : crApplicationsOpen ? (
              <div className="space-y-4 rounded-2xl border border-orange-200 bg-orange-50/60 p-5">
                <h2 className="text-base font-bold text-slate-900">
                  Apply as Class / Girls Representative (CR / GR)
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Submit your Full Name, Mobile, Role (CR or GR), Program,
                  Semester, and Section. Your account enters the Waiting List
                  until approved by Admin ({adminContactPhone}).
                </p>
                <Link
                  href="/cr/apply"
                  className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-5 py-3 text-base font-semibold text-white transition-colors"
                >
                  <UserPlus className="h-4 w-4" />
                  Open CR / GR Application Form
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            ) : (
              <div className="space-y-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
                <h2 className="text-base font-bold text-slate-900">
                  CR &amp; GR Applications Closed
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  CR &amp; GR self-applications are currently closed by the
                  Administrator. Please contact the Administrator directly for
                  manual application and account creation.
                </p>
                <a
                  href={`https://wa.me/${adminContactPhone
                    .replace(/\D/g, "")
                    .replace(/^0/, "92")}?text=${encodeURIComponent(
                    "Assalam-o-Alaikum, I would like to request manual CR account creation for AWKUM CS Party 2026."
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2.5 text-sm font-bold text-white transition-colors"
                >
                  <Phone className="h-4 w-4" />
                  Contact Administrator on WhatsApp
                </a>
              </div>
            )}
          </div>
        </BlurReveal>
      </main>
    </MotionProvider>
  );
}
