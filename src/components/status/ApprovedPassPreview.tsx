"use client";

import { useState } from "react";
import { Calendar, Check, Download, MapPin, Ticket } from "lucide-react";
import { useTiltSpotlight } from "@/components/ui/motion-kit";
import { Button } from "@/components/ui";
import type { PublicStatusPayload } from "@/lib/status/lookup";

function formatEventDate(event: PublicStatusPayload["event"]): string {
  const parts: string[] = [];
  if (event.eventDate) {
    const d = new Date(event.eventDate);
    if (!Number.isNaN(d.getTime())) {
      parts.push(
        new Intl.DateTimeFormat("en-PK", {
          timeZone: "Asia/Karachi",
          day: "numeric",
          month: "short",
          year: "numeric",
        }).format(d)
      );
    } else {
      parts.push(event.eventDate);
    }
  } else {
    parts.push("17 Dec 2026");
  }
  if (event.doorsOpenTime) parts.push(event.doorsOpenTime);
  return parts.join(" · ");
}

async function renderFallbackPassPng(data: PublicStatusPayload): Promise<Blob> {
  const width = 800;
  const height = 1200;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unsupported");

  // Warm Studio White background
  ctx.fillStyle = "#faf8f5";
  ctx.fillRect(0, 0, width, height);

  // Outer white card with orange border
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#ea580c";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(32, 32, width - 64, height - 64, 40);
  ctx.fill();
  ctx.stroke();

  // Top Orange Gradient Header Band
  const hdr = ctx.createLinearGradient(32, 32, width - 32, 270);
  hdr.addColorStop(0, "#ea580c");
  hdr.addColorStop(1, "#f59e0b");
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(32, 32, width - 64, 240, [40, 40, 0, 0]);
  ctx.clip();
  ctx.fillStyle = hdr;
  ctx.fillRect(32, 32, width - 64, 240);
  ctx.restore();

  // Lanyard pill
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.beginPath();
  ctx.roundRect(width / 2 - 64, 58, 128, 16, 8);
  ctx.fill();

  // Department badge
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.beginPath();
  ctx.roundRect(width / 2 - 220, 96, 440, 36, 18);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 16px monospace";
  ctx.fillText(data.event.departmentName.toUpperCase(), width / 2, 120);

  // Event title
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 32px sans-serif";
  ctx.fillText(data.event.title, width / 2, 182);

  // Circular portrait overlapping banner
  const cx = width / 2;
  const cy = 285;
  const radius = 84;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  if (data.photoUrl) {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Photo load failed"));
        img.src = data.photoUrl!;
      });
      const scale = Math.max((radius * 2) / img.width, (radius * 2) / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
    } catch {
      ctx.fillStyle = "#ea580c";
      ctx.font = "bold 42px monospace";
      ctx.fillText(data.fullName.slice(0, 2).toUpperCase(), cx, cy + 14);
    }
  }
  ctx.restore();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Name & Reg ID
  ctx.fillStyle = "#0f172a";
  ctx.font = "800 34px sans-serif";
  ctx.fillText(data.fullName.toUpperCase(), width / 2, 422);

  ctx.fillStyle = "#fff7ed";
  ctx.strokeStyle = "#fed7aa";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(120, 446, width - 240, 44, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#9a3412";
  ctx.font = "bold 20px monospace";
  ctx.fillText(
    `${data.regId} · ${data.program.toUpperCase()} - SEM ${data.semester} (${data.section})`,
    width / 2,
    475
  );

  // Event Date, Time & Venue Box
  ctx.fillStyle = "#faf8f5";
  ctx.strokeStyle = "#e7dfd4";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(96, 514, width - 192, 92, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText(formatEventDate(data.event), width / 2, 552);
  ctx.fillStyle = "#475569";
  ctx.font = "600 20px sans-serif";
  ctx.fillText(
    data.event.venue || "To be announced soon",
    width / 2,
    586
  );

  // Zoomed-out QR container with generous quiet zone
  if (data.pass?.qrDataUrl) {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#e7dfd4";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(width / 2 - 155, 636, 310, 326, 28);
    ctx.fill();
    ctx.stroke();

    const qrImg = new Image();
    await new Promise<void>((resolve, reject) => {
      qrImg.onload = () => resolve();
      qrImg.onerror = () => reject(new Error("QR load failed"));
      qrImg.src = data.pass!.qrDataUrl;
    });
    ctx.drawImage(qrImg, width / 2 - 118, 662, 236, 236);

    ctx.fillStyle = "#c2410c";
    ctx.font = "bold 17px monospace";
    ctx.fillText("SCAN AT GATE", width / 2, 932);
  }

  // Perforated divider
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = "#dfd7cb";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 1004);
  ctx.lineTo(width - 56, 1004);
  ctx.stroke();
  ctx.setLineDash([]);

  // Clean Footer Pill
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.roundRect(110, 1042, width - 220, 56, 16);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 19px monospace";
  ctx.fillText("VALID FOR SINGLE ENTRY · DO NOT SHARE", width / 2, 1077);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png")
  );
  if (!blob) throw new Error("PNG export failed");
  return blob;
}

export function ApprovedPassPreview({ data }: { data: PublicStatusPayload }) {
  const { ref, handlers } = useTiltSpotlight<HTMLDivElement>({ maxTiltDeg: 6 });
  const [downloading, setDownloading] = useState(false);

  if (!data.pass) return null;

  const dateLine = formatEventDate(data.event);
  const venueLine = data.event.venue || "To be announced soon";

  async function handleDownload() {
    if (!data.pass) return;
    setDownloading(true);
    try {
      if (data.pass.cardDownloadUrl) {
        const a = document.createElement("a");
        a.href = data.pass.cardDownloadUrl;
        a.download = `${data.regId}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }

      const blob = await renderFallbackPassPng(data);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${data.regId}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-4">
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
          {/* Warm Orange Gradient Header */}
          <div className="bg-gradient-to-br from-orange-600 via-orange-500 to-amber-500 px-5 pt-4 pb-6 text-white text-center">
            <div className="mx-auto mb-3 h-2 w-14 rounded-full bg-white/35" />
            <span className="inline-block rounded-full border border-white/35 bg-white/15 px-3 py-0.5 font-mono-code text-[10px] font-bold tracking-wider uppercase">
              {data.event.departmentName}
            </span>
            <h3 className="mt-2 text-base sm:text-lg font-extrabold tracking-tight leading-snug">
              {data.event.title}
            </h3>
          </div>

          <div className="px-5 pb-5 -mt-6">
            {/* Student portrait + info */}
            <div className="flex flex-col items-center">
              <div className="relative h-16 w-16 rounded-full border-4 border-white bg-slate-100 overflow-hidden flex items-center justify-center shadow-lg">
                {data.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={data.photoUrl}
                    alt={data.fullName}
                    className="h-full w-full object-cover object-[50%_22%]"
                  />
                ) : (
                  <span className="font-mono-code text-base font-bold text-orange-700">
                    {data.fullName.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ring-white">
                  <Check className="h-3 w-3 stroke-[3]" />
                </span>
              </div>

              <p className="mt-2.5 text-sm font-extrabold tracking-wide text-slate-900 uppercase text-center">
                {data.fullName}
              </p>
              <div className="mt-1 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 font-mono-code text-[10px] font-bold text-orange-800 text-center">
                {data.regId} · {data.program.toUpperCase()} · Sem {data.semester} (
                {data.section})
              </div>
            </div>

            {/* Event Date, Time & Venue */}
            <div className="mt-3.5 rounded-2xl border border-[#ede4d8] bg-[#faf8f5] px-3.5 py-2.5 space-y-1 text-[11px] text-slate-700">
              <p className="flex items-center justify-center gap-1.5 font-semibold text-slate-900">
                <Calendar className="h-3.5 w-3.5 text-orange-600 shrink-0" />
                <span>{dateLine}</span>
              </p>
              <p className="flex items-center justify-center gap-1.5 text-slate-600 truncate">
                <MapPin className="h-3.5 w-3.5 text-orange-600 shrink-0" />
                <span className="truncate">{venueLine}</span>
              </p>
            </div>

            {/* Zoomed-out QR code container */}
            <div className="mx-auto mt-3.5 w-40 rounded-2xl border border-[#e7dfd4] bg-white p-3.5 text-center shadow-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={data.pass.qrDataUrl}
                alt={`Entry QR code for ${data.regId}`}
                className="mx-auto h-28 w-28"
              />
              <p className="mt-1.5 font-mono-code text-[9px] font-bold tracking-wider text-orange-700">
                SCAN AT GATE
              </p>
            </div>

            {/* Perforated divider */}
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

      <Button
        type="button"
        variant="primary"
        size="lg"
        className="w-full"
        loading={downloading}
        onClick={handleDownload}
      >
        <Download className="h-4 w-4" />
        Download Pass (PNG)
      </Button>
    </div>
  );
}
