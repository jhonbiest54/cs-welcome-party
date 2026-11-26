"use client";

import { Calendar, Check, MapPin, Ticket } from "lucide-react";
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
  const { ref, handlers } = useTiltSpotlight<HTMLDivElement>({ maxTiltDeg: 6 });
  const cleanTitle = eventTitle.replace(/\s*Pass$/i, "");

  return (
    <div className="relative mx-auto w-full max-w-[340px] sm:max-w-[360px]">
      <div
        aria-hidden="true"
        className="absolute -inset-4 rounded-[2.2rem] bg-gradient-to-br from-orange-400/25 via-amber-300/15 to-transparent blur-2xl"
      />

      <div
        ref={ref}
        {...handlers}
        className="advisor tool-card relative rounded-[1.75rem] border-2 border-orange-300 bg-white overflow-hidden shadow-2xl shadow-orange-950/10"
      >
        {/* Warm Orange & Slate Top Banner */}
        <div className="bg-gradient-to-br from-orange-600 via-orange-500 to-amber-500 px-5 pt-4 pb-5 text-white text-center">
          <div className="mx-auto mb-3 h-2 w-14 rounded-full bg-white/35" />
          <span className="inline-block rounded-full border border-white/35 bg-white/15 px-3 py-0.5 font-mono-code text-[10px] font-bold tracking-wider uppercase">
            {departmentName}
          </span>
          <h3 className="mt-2 text-base sm:text-lg font-extrabold tracking-tight leading-snug">
            {cleanTitle}
          </h3>
        </div>

        <div className="px-5 pb-5 -mt-6">
          {/* Circular specimen avatar */}
          <div className="flex flex-col items-center">
            <div className="relative h-16 w-16 rounded-full border-4 border-white bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-lg">
              <span className="font-mono-code text-base font-extrabold text-white">
                CS
              </span>
              <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ring-white">
                <Check className="h-3 w-3 stroke-[3]" />
              </span>
            </div>
            <p className="mt-2.5 text-sm font-extrabold tracking-wide text-slate-900 uppercase">
              SAMPLE ENTRY PASS
            </p>
            <div className="mt-1 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 font-mono-code text-[10px] font-bold text-orange-800">
              AWKUM-CS-2026-4821 · BSCS · {feeAmount} PKR
            </div>
          </div>

          {/* Event Date & Venue Strip */}
          <div className="mt-3.5 rounded-2xl border border-[#ede4d8] bg-[#faf8f5] px-3.5 py-2.5 space-y-1 text-[11px] text-slate-700">
            <p className="flex items-center justify-center gap-1.5 font-semibold text-slate-900">
              <Calendar className="h-3.5 w-3.5 text-orange-600 shrink-0" />
              <span>17 Dec 2026 · 10:00 AM</span>
            </p>
            <p className="flex items-center justify-center gap-1.5 text-slate-600 truncate">
              <MapPin className="h-3.5 w-3.5 text-orange-600 shrink-0" />
              <span className="truncate">{venueSubtitle}</span>
            </p>
          </div>

          {/* Zoomed-out, crisp QR with generous white quiet zone */}
          <div className="mx-auto mt-3.5 w-36 rounded-2xl border border-[#e7dfd4] bg-white p-3.5 text-center shadow-sm">
            <svg
              viewBox="0 0 100 100"
              className="mx-auto h-24 w-24 text-[#0f172a]"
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
            <p className="mt-1.5 font-mono-code text-[9px] font-bold tracking-wider text-orange-700">
              SCAN AT GATE
            </p>
          </div>

          {/* Perforated ticket divider */}
          <div className="relative my-3.5 flex items-center">
            <div className="-ml-5 h-4 w-2.5 rounded-r-full border border-l-0 border-orange-200 bg-[#faf8f5]" />
            <div className="flex-1 border-t border-dashed border-[#dfd7cb]" />
            <div className="-mr-5 h-4 w-2.5 rounded-l-full border border-r-0 border-orange-200 bg-[#faf8f5]" />
          </div>

          <div className="rounded-xl bg-slate-900 px-3 py-2 text-center">
            <p className="inline-flex items-center justify-center gap-1.5 font-mono-code text-[10px] font-bold tracking-wider text-white uppercase">
              <Ticket className="h-3.5 w-3.5 text-orange-400" />
              Valid for Single Entry · Do Not Share
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
