"use client";

import { useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  KeyRound,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button, useToast } from "@/components/ui";

export function CrFirstLoginPasswordGate({
  staffName,
  onCompleted,
}: {
  staffName: string;
  onCompleted: () => void;
}) {
  const { pushToast } = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checks = {
    len: newPassword.length >= 8,
    upper: /[A-Z]/.test(newPassword),
    lower: /[a-z]/.test(newPassword),
    num: /[0-9]/.test(newPassword),
    match: confirmPassword.length > 0 && newPassword === confirmPassword,
  };
  const allStrong =
    checks.len && checks.upper && checks.lower && checks.num && checks.match;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!allStrong) {
      setError("Please fulfill all strong password requirements below.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/cr/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok) {
        setError(json?.error ?? "Unable to update password.");
        return;
      }

      pushToast("Password updated! Starting quick portal guide.", "success");
      onCompleted();
    } catch {
      setError("Network error updating password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid flex items-center justify-center px-4 py-10 text-slate-900">
      <div className="w-full max-w-md rounded-3xl border border-[#e7dfd4] bg-white p-6 sm:p-8 shadow-sm space-y-5">
        <div className="space-y-2 text-center">
          <div className="h-12 w-12 rounded-2xl bg-orange-50 border border-orange-200 flex items-center justify-center mx-auto">
            <KeyRound className="h-6 w-6 text-orange-600" />
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 font-mono-code text-[10px] font-bold uppercase text-orange-700">
            First-Time Security Setup
          </span>
          <h1 className="text-xl font-extrabold text-slate-900">
            Welcome, {staffName}
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            For your security, please replace your temporary default password with
            a strong personal password before opening the CR desk.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Current Password
            </label>
            <div className="relative">
              <input
                type={showCurrent ? "text" : "password"}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password (e.g. Awkum123)"
                required
                className="w-full min-h-[44px] rounded-xl border border-[#dfd7cb] bg-white pl-3.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                aria-label={showCurrent ? "Hide current password" : "Show current password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              New Strong Password
            </label>
            <div className="relative">
              <input
                type={showNew ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 8 chars, upper, lower & number"
                required
                className="w-full min-h-[44px] rounded-xl border border-[#dfd7cb] bg-white pl-3.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? "Hide new password" : "Show new password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              Confirm New Strong Password
            </label>
            <div className="relative">
              <input
                type={showConfirm ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your new password"
                required
                className="w-full min-h-[44px] rounded-xl border border-[#dfd7cb] bg-white pl-3.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-orange-500"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* Live Password Strength Rules */}
          <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 grid grid-cols-2 gap-1.5 text-[11px]">
            {[
              { ok: checks.len, text: "8+ characters" },
              { ok: checks.upper, text: "Uppercase (A-Z)" },
              { ok: checks.lower, text: "Lowercase (a-z)" },
              { ok: checks.num, text: "Number (0-9)" },
              { ok: checks.match, text: "Passwords match" },
            ].map((item) => (
              <div
                key={item.text}
                className={`flex items-center gap-1.5 font-semibold ${
                  item.ok ? "text-emerald-700" : "text-slate-500"
                }`}
              >
                <CheckCircle2
                  className={`h-3.5 w-3.5 shrink-0 ${
                    item.ok ? "text-emerald-600" : "text-slate-300"
                  }`}
                />
                <span>{item.text}</span>
              </div>
            ))}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 flex items-start gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={submitting}
            className="w-full"
          >
            <ShieldCheck className="h-4 w-4" />
            Update Password &amp; Continue
          </Button>
        </form>
      </div>
    </div>
  );
}

export const CR_ONBOARDING_STEPS = [
  {
    shortLabel: "Overview",
    title: "Live Class Cash Overview",
    pointsTo: "summary",
    description:
      "Track your class in real time — every registered student updates your Collected & Cash Due cards immediately.",
    tips: [
      "Students: total non-rejected students under your class",
      "Collected: total fee PKR collected from those students",
      "Cash Due: remaining amount not yet submitted to Admin",
    ],
  },
  {
    shortLabel: "1. Students",
    title: "Register Class Students",
    pointsTo: "collect",
    description:
      "Add each student's details in the Students tab. Entries appear right below with instant search, status pills & Load More.",
    tips: [
      "Enter Student Name, Mobile (03XXXXXXXXX) & 13-digit CNIC",
      "Tap Register Student — green confirmation appears instantly",
      "Filter All / Pending / Approved or search by name/code anytime",
    ],
  },
  {
    shortLabel: "2. Settle",
    title: "Settle Funds to Admin",
    pointsTo: "transfer",
    description:
      "Admin approves student passes only after your payment settlement is submitted and verified.",
    tips: [
      "Checkmark the pending students to auto-calculate PKR total",
      "Cash: submit first, then upload written receipt once in history",
      "Online: copy Admin Easypaisa/Bank, pay & attach TRX + screenshot",
    ],
  },
  {
    shortLabel: "3. Passes",
    title: "Download Verified Passes",
    pointsTo: "passes",
    description:
      "As soon as Admin approves your settlement, students turn Approved and their QR passes unlock here.",
    tips: [
      "Search any approved student by Name, Reg ID, or Phone",
      "Download single student passes or all passes in one tap",
      "Tap Refresh anytime if Admin just verified your payment",
    ],
  },
] as const;

export function CrOnboardingGuideBanner({
  step,
  onSelectStep,
  onBack,
  onNext,
  onFinish,
}: {
  step: number;
  onSelectStep: (idx: number) => void;
  onBack: () => void;
  onNext: () => void;
  onFinish: () => void;
}) {
  const current = CR_ONBOARDING_STEPS[step] ?? CR_ONBOARDING_STEPS[0];
  const isLast = step >= CR_ONBOARDING_STEPS.length - 1;
  const pct = Math.round(((step + 1) / CR_ONBOARDING_STEPS.length) * 100);

  return (
    <div className="rounded-3xl border-2 border-orange-500 bg-white overflow-hidden shadow-lg shadow-orange-600/10">
      {/* Top Progress Bar */}
      <div className="h-1.5 w-full bg-orange-100">
        <div
          className="h-full bg-gradient-to-r from-orange-600 to-amber-500 transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="p-4 sm:p-5 space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-xl bg-gradient-to-br from-orange-600 to-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Compass className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="font-mono-code text-[10px] font-bold uppercase tracking-wider text-orange-600">
                Interactive Guide · Step {step + 1} of{" "}
                {CR_ONBOARDING_STEPS.length}
              </p>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {current.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onFinish}
            aria-label="Close portal guide"
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Clickable Step Selector Pills */}
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#faf8f5] border border-[#ede4d8] p-1">
          {CR_ONBOARDING_STEPS.map((s, idx) => (
            <button
              key={s.shortLabel}
              type="button"
              onClick={() => onSelectStep(idx)}
              className={`min-h-[30px] rounded-lg px-1.5 text-[10px] sm:text-[11px] font-bold transition-colors truncate cursor-pointer ${
                idx === step
                  ? "bg-orange-600 text-white shadow-2xs"
                  : idx < step
                    ? "bg-orange-100/80 text-orange-800"
                    : "text-slate-600 hover:bg-white"
              }`}
            >
              {s.shortLabel}
            </button>
          ))}
        </div>

        <p className="text-xs text-slate-700 leading-relaxed">
          {current.description}
        </p>

        <ul className="rounded-2xl border border-orange-100 bg-orange-50/55 p-3 space-y-1.5 text-[11px] text-slate-800">
          {current.tips.map((tip) => (
            <li key={tip} className="flex items-start gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-orange-600 shrink-0 mt-0.5" />
              <span>{tip}</span>
            </li>
          ))}
        </ul>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={onFinish}
            className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            Skip Guide
          </button>

          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={onBack}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-[#dfd7cb] bg-white px-3 text-xs font-semibold text-slate-700 hover:border-orange-300 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={isLast ? onFinish : onNext}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-orange-600 hover:bg-orange-700 px-4 text-xs font-bold text-white cursor-pointer"
            >
              {isLast ? "Finish Guide" : "Next Step"}
              {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
