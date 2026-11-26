"use client";

import { useState } from "react";
import { Check, Download, ShieldCheck } from "lucide-react";
import { useTiltSpotlight } from "@/components/ui/motion-kit";
import { Button } from "@/components/ui";
import type { PublicStatusPayload } from "@/lib/status/lookup";

function formatVenueLine(event: PublicStatusPayload["event"]): string {
  const parts: string[] = [];
  if (event.venue) parts.push(event.venue);
  if (event.eventDate) parts.push(event.eventDate);
  if (event.doorsOpenTime) parts.push(`Doors ${event.doorsOpenTime}`);
  return parts.length > 0 ? parts.join(" · ") : "Venue & date to be announced";
}

async function renderFallbackPassPng(data: PublicStatusPayload): Promise<Blob> {
  const width = 800;
  const height = 1200;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unsupported");

  // Deep navy card background
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, "#0f172a");
  bg.addColorStop(0.55, "#0b1220");
  bg.addColorStop(1, "#070b14");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle dotted pattern
  ctx.fillStyle = "rgba(255,255,255,0.04)";
  for (let y = 32; y < height; y += 28) {
    for (let x = 32; x < width; x += 28) {
      ctx.beginPath();
      ctx.arc(x, y, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Outer orange border
  ctx.strokeStyle = "#f97316";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(24, 24, width - 48, height - 48, 36);
  ctx.stroke();

  // Lanyard slot
  ctx.fillStyle = "#050810";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(width / 2 - 70, 56, 140, 22, 11);
  ctx.fill();
  ctx.stroke();

  // Dept pill
  ctx.fillStyle = "rgba(249, 115, 22, 0.16)";
  ctx.strokeStyle = "rgba(251, 146, 60, 0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(width / 2 - 220, 110, 440, 40, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fdba74";
  ctx.font = "bold 18px monospace";
  ctx.textAlign = "center";
  ctx.fillText(data.event.departmentName.toUpperCase(), width / 2, 136);

  // Title & venue
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 38px sans-serif";
  ctx.fillText(data.event.title.toUpperCase(), width / 2, 202);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "500 20px sans-serif";
  ctx.fillText(formatVenueLine(data.event), width / 2, 242);

  // Portrait circle
  const cx = width / 2;
  const cy = 355;
  const radius = 78;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "#1e293b";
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
      ctx.fillStyle = "#fdba74";
      ctx.font = "bold 42px monospace";
      ctx.fillText("CS", cx, cy + 14);
    }
  }
  ctx.restore();

  ctx.strokeStyle = "#f97316";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Name & Reg ID pill
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 34px sans-serif";
  ctx.fillText(data.fullName.toUpperCase(), width / 2, 488);

  ctx.fillStyle = "#0f172a";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(120, 514, width - 240, 44, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 20px monospace";
  ctx.fillText(
    `${data.regId} · ${data.program.toUpperCase()} - SEM ${data.semester} (${data.section})`,
    width / 2,
    543
  );

  // QR Container
  if (data.pass?.qrDataUrl) {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#f97316";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(width / 2 - 165, 592, 330, 360, 28);
    ctx.fill();
    ctx.stroke();

    const qrImg = new Image();
    await new Promise<void>((resolve, reject) => {
      qrImg.onload = () => resolve();
      qrImg.onerror = () => reject(new Error("QR load failed"));
      qrImg.src = data.pass!.qrDataUrl;
    });
    ctx.drawImage(qrImg, width / 2 - 135, 616, 270, 270);

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 18px monospace";
    ctx.fillText("HMAC-SHA256 VERIFIED", width / 2, 922);
  }

  // Perforated divider
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(48, 995);
  ctx.lineTo(width - 48, 995);
  ctx.stroke();
  ctx.setLineDash([]);

  // Warning pill
  ctx.fillStyle = "rgba(136, 19, 55, 0.55)";
  ctx.strokeStyle = "rgba(244, 63, 94, 0.5)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(96, 1026, width - 192, 44, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#fecdd3";
  ctx.font = "bold 18px monospace";
  ctx.fillText(
    "SINGLE-ENTRY CRYPTOGRAPHIC PASS — DO NOT SHARE",
    width / 2,
    1054
  );

  // Signature footer
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 18px monospace";
  ctx.fillText(
    `PAYMENT CONFIRMED · SIG: ${data.pass?.sigPreview ?? "VERIFIED"}`,
    width / 2,
    1122
  );

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png")
  );
  if (!blob) throw new Error("PNG export failed");
  return blob;
}

export function ApprovedPassPreview({ data }: { data: PublicStatusPayload }) {
  const { ref, handlers } = useTiltSpotlight<HTMLDivElement>({ maxTiltDeg: 5 });
  const [downloading, setDownloading] = useState(false);

  if (!data.pass) return null;

  const venueLine = formatVenueLine(data.event);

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
          className="absolute -inset-4 rounded-[2.2rem] bg-gradient-to-br from-orange-400/20 via-amber-300/15 to-transparent blur-2xl"
        />

        <div
          ref={ref}
          {...handlers}
          className="advisor tool-card relative rounded-[1.75rem] border border-orange-300/80 bg-gradient-to-b from-[#0f172a] via-[#0b1220] to-[#070b14] p-5 shadow-2xl shadow-slate-900/20"
        >
          {/* Lanyard slot */}
          <div className="mx-auto mb-3.5 h-2.5 w-14 rounded-full border border-slate-700/80 bg-[#060a13]" />

          <div className="text-center space-y-2">
            <span className="inline-block rounded-full border border-orange-400/45 bg-orange-500/15 px-3 py-1 font-mono-code text-[10px] font-semibold tracking-wider text-orange-300 uppercase">
              {data.event.departmentName}
            </span>
            <h3 className="text-lg font-extrabold tracking-tight text-white uppercase">
              {data.event.title}
            </h3>
            <p className="text-[11px] text-slate-300 truncate">{venueLine}</p>
          </div>

          {/* Student portrait + info */}
          <div className="my-4 flex flex-col items-center">
            <div className="relative h-16 w-16 rounded-full border-2 border-orange-400 bg-slate-800 overflow-hidden flex items-center justify-center shadow-lg">
              {data.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={data.photoUrl}
                  alt={data.fullName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="font-mono-code text-base font-bold text-orange-200">
                  {data.fullName.slice(0, 2).toUpperCase()}
                </span>
              )}
              <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-orange-500 text-white flex items-center justify-center ring-2 ring-[#0b1220]">
                <Check className="h-3 w-3 stroke-[3]" />
              </span>
            </div>

            <p className="mt-2.5 text-sm font-extrabold tracking-wide text-white uppercase text-center">
              {data.fullName}
            </p>
            <div className="mt-1.5 rounded-full border border-slate-700/70 bg-slate-900/80 px-3 py-1 font-mono-code text-[10px] text-slate-200 text-center">
              {data.regId} · {data.program.toUpperCase()} · Sem {data.semester} (
              {data.section})
            </div>
          </div>

          {/* Real QR code container */}
          <div className="mx-auto w-44 rounded-2xl border-2 border-orange-400/80 bg-white p-3 text-center shadow-inner">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={data.pass.qrDataUrl}
              alt={`Entry QR code for ${data.regId}`}
              className="mx-auto h-32 w-32"
            />
            <p className="mt-1 font-mono-code text-[9px] font-bold tracking-wider text-slate-800">
              HMAC-SHA256 VERIFIED
            </p>
          </div>

          {/* Perforated divider */}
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
              SIG: {data.pass.sigPreview}
            </p>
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
