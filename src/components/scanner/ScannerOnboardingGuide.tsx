"use client";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  X,
} from "lucide-react";

export const SCANNER_ONBOARDING_STEPS = [
  {
    shortLabel: "1. Camera",
    title: "Camera QR Scan & Gate Modes",
    pointsTo: "camera",
    description:
      "Tap Start Camera and point at the student's QR pass. Choose Gate Check-In to record entry, or Inspect Only to preview details without checking them in.",
    tips: [
      "Green VALID: verified student — welcome them in",
      "Red DUPLICATE: pass already used earlier (shows exact time)",
      "Amber INVALID / NOT ALLOWED: counterfeit or unapproved pass",
    ],
  },
  {
    shortLabel: "2. Manual",
    title: "Manual Verification (Reg ID / CNIC)",
    pointsTo: "manual",
    description:
      "If a student's screen is cracked or camera glare blocks QR reading, tap Manual Verification anytime.",
    tips: [
      "Enter full Reg ID (AWKUM-CS-2026-1234), last 4 digits (1234), or 13-digit CNIC",
      "Works both online (live DB) and offline (cached passes)",
      "Shows student's Full Name, Reg ID, Class & Entry Status",
    ],
  },
  {
    shortLabel: "3. Sync",
    title: "Offline Cache & Auto-Sync",
    pointsTo: "cache",
    description:
      "Approved passes are cached in your device for instant zero-signal gate scanning and auto-synced to Admin whenever internet returns.",
    tips: [
      "Tap the Cache pill at the top to pull new approved passes",
      "Offline scans (Valid, Duplicate & Invalid) queue automatically",
      "Synced records & your scanner name appear live in Recent Verifications",
    ],
  },
] as const;

export function ScannerOnboardingGuide({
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
  const current =
    SCANNER_ONBOARDING_STEPS[step] ?? SCANNER_ONBOARDING_STEPS[0];
  const isLast = step >= SCANNER_ONBOARDING_STEPS.length - 1;
  const pct = Math.round(((step + 1) / SCANNER_ONBOARDING_STEPS.length) * 100);

  return (
    <div className="rounded-3xl border-2 border-orange-500 bg-slate-900 overflow-hidden shadow-2xl shadow-orange-600/15">
      <div className="h-1.5 w-full bg-slate-800">
        <div
          className="h-full bg-gradient-to-r from-orange-600 to-amber-400 transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-8 w-8 rounded-xl bg-gradient-to-br from-orange-600 to-amber-500 text-white flex items-center justify-center shrink-0">
              <Compass className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="font-mono-code text-[10px] font-bold uppercase tracking-wider text-orange-400">
                Scanner Guide · Step {step + 1} of{" "}
                {SCANNER_ONBOARDING_STEPS.length}
              </p>
              <h2 className="text-sm font-extrabold text-white truncate">
                {current.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onFinish}
            aria-label="Close scanner guide"
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-950 border border-slate-800 p-1">
          {SCANNER_ONBOARDING_STEPS.map((s, idx) => (
            <button
              key={s.shortLabel}
              type="button"
              onClick={() => onSelectStep(idx)}
              className={`min-h-[30px] rounded-lg px-2 text-[11px] font-bold transition-colors truncate cursor-pointer ${
                idx === step
                  ? "bg-orange-600 text-white"
                  : idx < step
                    ? "bg-orange-950/60 text-orange-300"
                    : "text-slate-400 hover:text-white"
              }`}
            >
              {s.shortLabel}
            </button>
          ))}
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          {current.description}
        </p>

        <ul className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3 space-y-1.5 text-[11px] text-slate-200">
          {current.tips.map((tip) => (
            <li key={tip} className="flex items-start gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-orange-400 shrink-0 mt-0.5" />
              <span>{tip}</span>
            </li>
          ))}
        </ul>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={onFinish}
            className="text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
          >
            Skip Guide
          </button>
          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={onBack}
                className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:border-orange-400 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}
            <button
              type="button"
              onClick={isLast ? onFinish : onNext}
              className="min-h-[34px] inline-flex items-center gap-1 rounded-xl bg-orange-600 hover:bg-orange-500 px-3.5 text-xs font-bold text-white cursor-pointer"
            >
              {isLast ? "Start Scanning" : "Next"}
              {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
