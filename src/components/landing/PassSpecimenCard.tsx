"use client";

import { Check, ShieldCheck } from "lucide-react";
import { useTiltSpotlight } from "@/components/ui/motion-kit";

export function PassSpecimenCard({
  eventTitle,
  departmentName,
  venueSubtitle,
  feeAmount,
}: {
  eventTitle: string;
  departmentName: string;
  venueSubtitle: string;
  feeAmount: number;
}) {
  const { ref, handlers } = useTiltSpotlight<HTMLDivElement>({ maxTiltDeg: 5 });

  return (
    <div className="relative mx-auto w-full max-w-[340px] sm:max-w-[360px]">
      {/* Warm orange/amber studio aura behind floating pass */}
      <div
        aria-hidden="true"
        className="absolute -inset-4 rounded-[2.2rem] bg-gradient-to-br from-orange-400/20 via-amber-300/15 to-transparent blur-2xl"
      />

      <div
        ref={ref}
        {...handlers}
        className="advisor tool-card relative rounded-[1.75rem] border border-orange-300/80 bg-gradient-to-b from-[#0f172a] via-[#0b1220] to-[#070b14] p-5 shadow-2xl shadow-slate-900/20"
      >
        {/* Subtle inner frame + lanyard cutout */}
        <div className="mx-auto mb-3.5 h-2.5 w-14 rounded-full border border-slate-700/80 bg-[#060a13]" />

        <div className="text-center space-y-2">
          <span className="inline-block rounded-full border border-orange-400/45 bg-orange-500/15 px-3 py-1 font-mono-code text-[10px] font-semibold tracking-wider text-orange-300 uppercase">
            {departmentName}
          </span>
          <h3 className="text-lg font-extrabold tracking-tight text-white uppercase">
            {eventTitle} Pass
          </h3>
          <p className="text-[11px] text-slate-300 truncate">{venueSubtitle}</p>
        </div>

        {/* Circular specimen avatar with orange-emerald accent ring */}
        <div className="my-4 flex flex-col items-center">
          <div className="relative h-16 w-16 rounded-full border-2 border-orange-400 bg-gradient-to-br from-orange-500/25 to-slate-800 flex items-center justify-center shadow-lg">
            <span className="font-mono-code text-base font-bold text-orange-200">
              CS
            </span>
            <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-orange-500 text-white flex items-center justify-center ring-2 ring-[#0b1220]">
              <Check className="h-3 w-3 stroke-[3]" />
            </span>
          </div>
          <p className="mt-2.5 text-sm font-extrabold tracking-wide text-white uppercase">
            SAMPLE PASS SPECIMEN
          </p>
          <div className="mt-1.5 rounded-full border border-slate-700/70 bg-slate-900/80 px-3 py-1 font-mono-code text-[10px] text-slate-200">
            AWKUM-CS-2026-4821 · BSCS · {feeAmount} PKR
          </div>
        </div>

        {/* Crisp white QR specimen frame */}
        <div className="mx-auto w-40 rounded-2xl border-2 border-orange-400/80 bg-white p-3 text-center shadow-inner">
          <svg
            viewBox="0 0 100 100"
            className="mx-auto h-28 w-28 text-[#0f172a]"
            aria-hidden="true"
          >
            <rect x="6" y="6" width="26" height="26" rx="3" fill="none" stroke="currentColor" strokeWidth="6" />
            <rect x="13" y="13" width="12" height="12" fill="currentColor" />
            <rect x="68" y="6" width="26" height="26" rx="3" fill="none" stroke="currentColor" strokeWidth="6" />
            <rect x="75" y="13" width="12" height="12" fill="currentColor" />
            <rect x="6" y="68" width="26" height="26" rx="3" fill="none" stroke="currentColor" strokeWidth="6" />
            <rect x="13" y="75" width="12" height="12" fill="currentColor" />
            <path
              d="M40 8h8v8h-8zm12 0h8v16h-8zm-12 16h8v8h-8zm8 12h16v8H48zm-12 8h8v16h-8zm24 4h12v8H60zm16 0h16v8H76zM44 60h12v12H44zm20 12h12v12H64zm16 0h12v20H80zM40 76h8v16h-8zm16 8h8v8h-8z"
              fill="currentColor"
            />
          </svg>
          <p className="mt-1 font-mono-code text-[9px] font-bold tracking-wider text-slate-800">
            HMAC-SHA256 VERIFIED
          </p>
        </div>

        {/* Perforated ticket divider */}
        <div className="relative my-4 flex items-center">
          <div className="-ml-5 h-4 w-2.5 rounded-r-full border border-l-0 border-orange-400/45 bg-[#faf8f5]" />
          <div className="flex-1 border-t border-dashed border-slate-700" />
          <div className="-mr-5 h-4 w-2.5 rounded-l-full border border-r-0 border-orange-400/45 bg-[#faf8f5]" />
        </div>

        <div className="space-y-2 text-center">
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-2.5 py-1.5 font-mono-code text-[9px] font-semibold tracking-wider text-rose-200">
            SINGLE-ENTRY CRYPTOGRAPHIC PASS — DO NOT SHARE
          </div>
          <p className="inline-flex items-center justify-center gap-1.5 font-mono-code text-[10px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-orange-400" />
            SIG: 858D32002C...C8083E0F
          </p>
        </div>
      </div>
    </div>
  );
}
