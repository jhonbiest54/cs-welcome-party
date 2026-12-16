"use client";

import { useState } from "react";
import { Calendar, Check, Download, MapPin, Moon, Sun, Ticket } from "lucide-react";
import { useTiltSpotlight } from "@/components/ui/motion-kit";
import { Button } from "@/components/ui";
import { CS_LOGO_SRC, CsLogoFrame } from "@/components/brand/CsLogo";
import type { PublicStatusPayload } from "@/lib/status/lookup";

type CardTheme = "dark" | "light";
type AccentKey = "orange" | "emerald" | "amber";

const ACCENTS: Record<
  AccentKey,
  { label: string; hex: string; border: string; pill: string; badge: string }
> = {
  orange: {
    label: "CS Orange",
    hex: "#f97316",
    border: "border-orange-400/70",
    pill: "bg-orange-500",
    badge: "text-orange-300",
  },
  emerald: {
    label: "Emerald",
    hex: "#10b981",
    border: "border-emerald-400/70",
    pill: "bg-emerald-500",
    badge: "text-emerald-300",
  },
  amber: {
    label: "Gold",
    hex: "#f59e0b",
    border: "border-amber-400/70",
    pill: "bg-amber-500",
    badge: "text-amber-300",
  },
};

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
    parts.push("22 Dec 2026");
  }
  if (event.doorsOpenTime) parts.push(event.doorsOpenTime);
  return parts.join(" · ");
}

async function renderStyledPassPng(
  data: PublicStatusPayload,
  theme: CardTheme,
  accent: AccentKey
): Promise<Blob> {
  const width = 800;
  const height = 1200;
  const dpr = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unsupported");
  ctx.scale(dpr, dpr);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const accentHex = ACCENTS[accent].hex;
  const isDark = theme === "dark";

  if (isDark) {
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, "#0f172a");
    bg.addColorStop(0.55, "#0b1220");
    bg.addColorStop(1, "#070b14");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = "rgba(255,255,255,0.04)";
    for (let y = 32; y < height; y += 28) {
      for (let x = 32; x < width; x += 28) {
        ctx.beginPath();
        ctx.arc(x, y, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(24, 24, width - 48, height - 48, 36);
    ctx.stroke();

    // Lanyard slot
    ctx.fillStyle = "#050810";
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(width / 2 - 70, 52, 140, 20, 10);
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = "#faf8f5";
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(24, 24, width - 48, height - 48, 36);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#e7dfd4";
    ctx.beginPath();
    ctx.roundRect(width / 2 - 70, 52, 140, 20, 10);
    ctx.fill();
  }

  // Dept pill
  ctx.textAlign = "center";
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.08)" : "#fff7ed";
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(width / 2 - 250, 96, 500, 38, 19);
  ctx.fill();
  ctx.stroke();

  // Crisp top-right CS department emblem
  try {
    const csLogoImg = new Image();
    csLogoImg.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      csLogoImg.onload = () => resolve();
      csLogoImg.onerror = () => reject(new Error("CS logo load failed"));
      csLogoImg.src = CS_LOGO_SRC;
    });
    const bx = width - 102;
    const by = 40;
    const bSize = 56;
    ctx.save();
    ctx.fillStyle = isDark ? "#0b1220" : "#ffffff";
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bSize, bSize, 14);
    ctx.fill();
    ctx.stroke();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(csLogoImg, bx + 5, by + 5, bSize - 10, bSize - 10);
    ctx.restore();
  } catch {
    // Ignore optional emblem load issue offline
  }

  ctx.fillStyle = isDark ? "#fed7aa" : "#9a3412";
  ctx.font = "bold 16px monospace";
  ctx.fillText(
    `${data.event.departmentName.toUpperCase()} · AWKUM`,
    width / 2,
    120
  );

  // Event Title (sized with generous side padding)
  ctx.fillStyle = isDark ? "#ffffff" : "#0f172a";
  ctx.font = "800 26px sans-serif";
  ctx.fillText(data.event.title, width / 2, 180, width - 110);

  // Portrait circle
  const cx = width / 2;
  const cy = 286;
  const radius = 78;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = isDark ? "#1e293b" : "#f1f5f9";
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
      ctx.fillStyle = accentHex;
      ctx.font = "bold 40px monospace";
      ctx.fillText(data.fullName.slice(0, 2).toUpperCase(), cx, cy + 14);
    }
  }
  ctx.restore();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Verified emerald check badge
  ctx.fillStyle = "#10b981";
  ctx.beginPath();
  ctx.arc(cx + 54, cy + 54, 19, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isDark ? "#0b1220" : "#ffffff";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(cx + 46, cy + 54);
  ctx.lineTo(cx + 52, cy + 60);
  ctx.lineTo(cx + 63, cy + 47);
  ctx.stroke();

  // Name & Reg ID
  ctx.fillStyle = isDark ? "#ffffff" : "#0f172a";
  ctx.font = "800 34px sans-serif";
  ctx.fillText(data.fullName.toUpperCase(), width / 2, 416);

  ctx.fillStyle = isDark ? "#0f172a" : "#fff7ed";
  ctx.strokeStyle = isDark ? "#334155" : "#fed7aa";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(110, 440, width - 220, 42, 21);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isDark ? "#e2e8f0" : "#9a3412";
  ctx.font = "bold 19px monospace";
  ctx.fillText(
    `${data.regId} · ${data.program.toUpperCase()} - Sem ${data.semester} (${data.section})`,
    width / 2,
    467
  );

  // Event Date, Time & Venue Box
  ctx.fillStyle = isDark ? "rgba(15, 23, 42, 0.85)" : "#faf8f5";
  ctx.strokeStyle = isDark ? "#1e293b" : "#e7dfd4";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(96, 504, width - 192, 88, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isDark ? "#ffffff" : "#0f172a";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText(formatEventDate(data.event), width / 2, 540);
  ctx.fillStyle = isDark ? "#cbd5e1" : "#475569";
  ctx.font = "600 19px sans-serif";
  ctx.fillText(data.event.venue || "To be announced soon", width / 2, 574);

  // Larger crisp QR container
  if (data.pass?.qrDataUrl) {
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(width / 2 - 180, 620, 360, 360, 28);
    ctx.fill();
    ctx.stroke();

    const qrImg = new Image();
    await new Promise<void>((resolve, reject) => {
      qrImg.onload = () => resolve();
      qrImg.onerror = () => reject(new Error("QR load failed"));
      qrImg.src = data.pass!.qrDataUrl;
    });
    ctx.drawImage(qrImg, width / 2 - 156, 644, 312, 312);
  }

  // Perforated divider
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = isDark ? "#334155" : "#dfd7cb";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 1020);
  ctx.lineTo(width - 56, 1020);
  ctx.stroke();
  ctx.setLineDash([]);

  // Clean Official Footer Pill
  ctx.fillStyle = isDark ? "rgba(255,255,255,0.08)" : "#0f172a";
  ctx.beginPath();
  ctx.roundRect(110, 1054, width - 220, 54, 16);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 19px monospace";
  ctx.fillText("VALID FOR SINGLE ENTRY · DO NOT SHARE", width / 2, 1088);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png")
  );
  if (!blob) throw new Error("PNG export failed");
  return blob;
}

export function ApprovedPassPreview({ data }: { data: PublicStatusPayload }) {
  const { ref, handlers } = useTiltSpotlight<HTMLDivElement>({ maxTiltDeg: 5 });
  const [theme, setTheme] = useState<CardTheme>("dark");
  const [accent, setAccent] = useState<AccentKey>("orange");
  const [downloading, setDownloading] = useState(false);

  if (!data.pass) return null;

  const dateLine = formatEventDate(data.event);
  const venueLine = data.event.venue || "To be announced soon";
  const isDark = theme === "dark";
  const acc = ACCENTS[accent];

  async function handleDownload(selectedTheme: CardTheme) {
    if (!data.pass) return;
    setDownloading(true);
    try {
      const blob = await renderStyledPassPng(data, selectedTheme, accent);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${data.regId}-${selectedTheme}.png`;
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
      {/* Theme & Accent Customizer */}
      <div className="rounded-2xl border border-[#e7dfd4] bg-white p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-700">Pass Theme</span>
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#faf8f5] p-1 border border-[#ede4d8]">
            <button
              type="button"
              onClick={() => setTheme("dark")}
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-bold cursor-pointer ${
                isDark
                  ? "bg-slate-900 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Moon className="h-3.5 w-3.5" />
              Dark
            </button>
            <button
              type="button"
              onClick={() => setTheme("light")}
              className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-bold cursor-pointer ${
                !isDark
                  ? "bg-white text-slate-900 border border-[#dfd7cb] shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Sun className="h-3.5 w-3.5 text-orange-600" />
              Light
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-700">Accent</span>
          <div className="flex items-center gap-2">
            {(Object.keys(ACCENTS) as AccentKey[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-label={`Use ${ACCENTS[key].label} accent`}
                onClick={() => setAccent(key)}
                className={`h-7 w-7 rounded-full ${ACCENTS[key].pill} cursor-pointer transition-transform ${
                  accent === key
                    ? "ring-2 ring-offset-2 ring-slate-900 scale-110"
                    : "opacity-75 hover:opacity-100"
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Interactive 3D-Tilt Pass Preview */}
      <div className="relative mx-auto w-full max-w-[340px] sm:max-w-[360px]">
        <div
          aria-hidden="true"
          className="absolute -inset-4 rounded-[2.2rem] bg-gradient-to-br from-orange-400/20 via-amber-300/15 to-transparent blur-2xl"
        />

        <div
          ref={ref}
          {...handlers}
          className={`advisor tool-card relative rounded-[1.75rem] border-2 ${acc.border} p-5 shadow-2xl transition-colors ${
            isDark
              ? "bg-gradient-to-b from-[#0f172a] via-[#0b1220] to-[#070b14] text-white shadow-slate-900/25"
              : "bg-white text-slate-900 shadow-orange-950/10"
          }`}
        >
          {/* Lanyard slot + crisp top-right CS crest */}
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="w-7 shrink-0" aria-hidden="true" />
            <div
              className={`h-2.5 w-14 rounded-full border ${
                isDark
                  ? "border-slate-700/80 bg-[#060a13]"
                  : "border-[#dfd7cb] bg-[#faf8f5]"
              }`}
            />
            <CsLogoFrame
              size="xs"
              variant={isDark ? "dark" : "light"}
              alt="AWKUM CS Crest"
            />
          </div>

          <div className="text-center space-y-2">
            <span
              className={`inline-block rounded-full border ${acc.border} px-3 py-1 font-mono-code text-[10px] font-semibold tracking-wider uppercase ${
                isDark
                  ? `bg-white/5 ${acc.badge}`
                  : "bg-orange-50 text-orange-800"
              }`}
            >
              {data.event.departmentName} · AWKUM
            </span>
            <h3 className="text-base sm:text-lg font-extrabold tracking-tight leading-snug">
              {data.event.title}
            </h3>
          </div>

          {/* Student portrait + info */}
          <div className="my-3.5 flex flex-col items-center">
            <div
              className={`relative h-16 w-16 rounded-full border-2 ${acc.border} overflow-hidden flex items-center justify-center shadow-lg ${
                isDark ? "bg-slate-800" : "bg-slate-100"
              }`}
            >
              {data.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={data.photoUrl}
                  alt={data.fullName}
                  className="h-full w-full object-cover object-[50%_22%]"
                />
              ) : (
                <span className="font-mono-code text-base font-bold text-orange-400">
                  {data.fullName.slice(0, 2).toUpperCase()}
                </span>
              )}
              <span
                className={`absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-emerald-500 text-white flex items-center justify-center ring-2 ${
                  isDark ? "ring-[#0b1220]" : "ring-white"
                }`}
              >
                <Check className="h-3 w-3 stroke-[3]" />
              </span>
            </div>

            <p className="mt-2.5 text-sm font-extrabold tracking-wide uppercase text-center">
              {data.fullName}
            </p>
            <div
              className={`mt-1.5 rounded-full border px-3 py-1 font-mono-code text-[10px] text-center ${
                isDark
                  ? "border-slate-700/80 bg-slate-900/85 text-slate-200"
                  : "border-orange-200 bg-orange-50 font-bold text-orange-800"
              }`}
            >
              {data.regId} · {data.program.toUpperCase()} · Sem {data.semester} (
              {data.section})
            </div>
          </div>

          {/* Event Date, Time & Venue */}
          <div
            className={`mb-3.5 rounded-2xl border px-3.5 py-2.5 space-y-1 text-[11px] ${
              isDark
                ? "border-slate-800 bg-slate-900/75 text-slate-200"
                : "border-[#ede4d8] bg-[#faf8f5] text-slate-700"
            }`}
          >
            <p className="flex items-center justify-center gap-1.5 font-semibold">
              <Calendar className="h-3.5 w-3.5 text-orange-500 shrink-0" />
              <span>{dateLine}</span>
            </p>
            <p className="flex items-center justify-center gap-1.5 opacity-85 truncate">
              <MapPin className="h-3.5 w-3.5 text-orange-500 shrink-0" />
              <span className="truncate">{venueLine}</span>
            </p>
          </div>

          {/* Larger crisp QR code container */}
          <div
            className={`mx-auto w-44 rounded-2xl border-2 ${acc.border} bg-white p-2.5 text-center shadow-inner`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={data.pass.qrDataUrl}
              alt={`Entry QR code for ${data.regId}`}
              className="mx-auto h-36 w-36"
            />
          </div>

          {/* Perforated divider */}
          <div className="relative my-4 flex items-center">
            <div
              className={`-ml-5 h-4 w-2.5 rounded-r-full border border-l-0 ${acc.border} bg-[#faf8f5]`}
            />
            <div
              className={`flex-1 border-t border-dashed ${
                isDark ? "border-slate-700" : "border-[#dfd7cb]"
              }`}
            />
            <div
              className={`-mr-5 h-4 w-2.5 rounded-l-full border border-r-0 ${acc.border} bg-[#faf8f5]`}
            />
          </div>

          <div
            className={`rounded-xl px-3 py-2 text-center ${
              isDark
                ? "border border-white/10 bg-white/5 text-slate-100"
                : "bg-slate-900 text-white"
            }`}
          >
            <p className="inline-flex items-center justify-center gap-1.5 font-mono-code text-[10px] font-bold tracking-wider uppercase">
              <Ticket className="h-3.5 w-3.5 text-orange-400" />
              Valid for Single Entry · Do Not Share
            </p>
          </div>
        </div>
      </div>

      {/* Single Download Button matching exact selected Theme & Accent */}
      <Button
        type="button"
        variant="primary"
        size="lg"
        className="w-full"
        loading={downloading}
        onClick={() => handleDownload(theme)}
      >
        <Download className="h-4 w-4" />
        Download Pass (PNG)
      </Button>
    </div>
  );
}
