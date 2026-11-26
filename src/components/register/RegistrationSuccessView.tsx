"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Search,
  ArrowLeft,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { BlurReveal, copyToClipboard } from "@/components/ui/motion-kit";
import { Button, ToastProvider, useToast } from "@/components/ui";

interface RegSummary {
  regId: string;
  fullName: string;
  program: string;
  semester: number;
  section: string;
  amount: number;
  payMethod: string;
  createdAt: string;
}

function SuccessInner({ initialRegId }: { initialRegId: string }) {
  const { pushToast } = useToast();
  const [summary, setSummary] = useState<RegSummary>({
    regId: initialRegId || "AWKUM-CS-2026-0000",
    fullName: "Registered Student",
    program: "bscs",
    semester: 1,
    section: "A",
    amount: 2000,
    payMethod: "easypaisa",
    createdAt: new Date().toISOString(),
  });
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("awkum_cs_last_reg");
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<RegSummary>;
        if (!initialRegId || parsed.regId === initialRegId) {
          setSummary((prev) => ({ ...prev, ...parsed }));
        }
      }
    } catch {
      // Ignore
    }
  }, [initialRegId]);

  async function handleCopyId() {
    const ok = await copyToClipboard(summary.regId);
    if (ok) {
      setCopied(true);
      pushToast("Registration ID copied", "success");
      setTimeout(() => setCopied(false), 2000);
    }
  }

  async function handleDownloadSlip() {
    setDownloading(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 800;
      canvas.height = 1000;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Warm white background
      ctx.fillStyle = "#faf8f5";
      ctx.fillRect(0, 0, 800, 1000);

      // Subtle orange dot pattern
      ctx.fillStyle = "rgba(234, 88, 12, 0.12)";
      for (let y = 32; y < 1000; y += 28) {
        for (let x = 32; x < 800; x += 28) {
          ctx.beginPath();
          ctx.arc(x, y, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Main card container
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#ea580c";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(44, 44, 712, 912, 32);
      ctx.fill();
      ctx.stroke();

      // Header band
      ctx.fillStyle = "#fff7ed";
      ctx.beginPath();
      ctx.roundRect(72, 74, 656, 56, 28);
      ctx.fill();

      ctx.fillStyle = "#c2410c";
      ctx.font = "bold 20px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("DEPARTMENT OF COMPUTER SCIENCE · AWKUM", 400, 109);

      ctx.fillStyle = "#0f172a";
      ctx.font = "800 38px sans-serif";
      ctx.fillText("REGISTRATION SLIP 2026", 400, 188);

      ctx.fillStyle = "#526075";
      ctx.font = "600 20px sans-serif";
      ctx.fillText("Welcome & Farewell Party · Pending Payment Verification", 400, 226);

      // Reg ID pill
      ctx.fillStyle = "#ea580c";
      ctx.beginPath();
      ctx.roundRect(120, 268, 560, 94, 22);
      ctx.fill();

      ctx.fillStyle = "#ffedd5";
      ctx.font = "bold 16px monospace";
      ctx.fillText("UNIQUE REGISTRATION ID", 400, 298);

      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 34px monospace";
      ctx.fillText(summary.regId, 400, 342);

      // Details grid
      const rows = [
        ["STUDENT NAME", summary.fullName],
        [
          "CLASS",
          `${summary.program.toUpperCase()} · Semester ${summary.semester} · Section ${summary.section}`,
        ],
        ["PAYMENT METHOD", summary.payMethod.toUpperCase()],
        ["FEE AMOUNT", `${summary.amount} PKR`],
        ["STATUS", "PENDING ADMIN VERIFICATION"],
      ];

      ctx.textAlign = "left";
      let y = 420;
      for (const [label, value] of rows) {
        ctx.fillStyle = "#faf8f5";
        ctx.strokeStyle = "#e7dfd4";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(84, y, 632, 76, 16);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#64748b";
        ctx.font = "bold 14px sans-serif";
        ctx.fillText(label, 108, y + 28);

        ctx.fillStyle = "#0f172a";
        ctx.font = "bold 22px monospace";
        ctx.fillText(String(value).slice(0, 38), 108, y + 58);
        y += 94;
      }

      ctx.textAlign = "center";
      ctx.fillStyle = "#64748b";
      ctx.font = "600 17px sans-serif";
      ctx.fillText(
        "Keep this Reg ID safe. Check approval & download QR pass at /status",
        400,
        922
      );

      const url = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = `AWKUM-CS-Slip-${summary.regId}.png`;
      a.click();
      pushToast("Registration slip downloaded", "success");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <main className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 flex items-center justify-center px-4 py-10">
      <BlurReveal className="w-full max-w-xl rounded-3xl border border-[#e7dfd4] bg-white p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <span className="font-mono-code text-xs uppercase tracking-wider text-emerald-700 font-semibold">
                Registration Recorded
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                You Are Registered!
              </h1>
            </div>
          </div>

          <div className="h-10 w-10 rounded-xl bg-white p-1 ring-1 ring-orange-200 shrink-0">
            <Image
              src="/images/brand/cs-awkum-badge.webp"
              alt="AWKUM CS Crest"
              width={32}
              height={32}
              className="h-full w-full object-contain"
            />
          </div>
        </div>

        {/* Copyable Reg ID Card */}
        <div className="rounded-2xl border border-orange-200 bg-orange-50/80 p-5 text-center space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-orange-700">
            Save Your Unique Registration ID
          </p>
          <p className="font-mono-code text-xl sm:text-3xl font-extrabold tracking-tight text-slate-900 break-all">
            {summary.regId}
          </p>
          <button
            type="button"
            onClick={handleCopyId}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-orange-300 bg-white hover:bg-orange-100 px-4 py-2 text-sm font-semibold text-orange-700 transition-colors cursor-pointer"
          >
            {copied ? (
              <Check className="h-4 w-4 text-emerald-600" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            {copied ? "Copied to Clipboard" : "Copy Reg ID"}
          </button>
        </div>

        {/* Summary */}
        <div className="rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <span className="text-slate-500 uppercase tracking-wider">
              Student Name
            </span>
            <p className="text-sm font-bold text-slate-900 mt-0.5">
              {summary.fullName}
            </p>
          </div>
          <div>
            <span className="text-slate-500 uppercase tracking-wider">
              Class
            </span>
            <p className="font-mono-code text-sm font-semibold text-orange-700 uppercase mt-0.5">
              {summary.program} · Sem {summary.semester}-{summary.section}
            </p>
          </div>
          <div>
            <span className="text-slate-500 uppercase tracking-wider">
              Fee Submitted
            </span>
            <p className="font-mono-code text-sm font-semibold text-slate-900 mt-0.5">
              {summary.amount} PKR ({summary.payMethod})
            </p>
          </div>
          <div>
            <span className="text-slate-500 uppercase tracking-wider">
              Status
            </span>
            <p className="font-mono-code text-sm font-semibold text-amber-700 mt-0.5">
              PENDING VERIFICATION
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Button
            type="button"
            onClick={handleDownloadSlip}
            loading={downloading}
            className="flex-1"
          >
            <Download className="h-4 w-4" />
            Download Slip (PNG)
          </Button>
          <Link
            href="/status"
            className="min-h-[48px] flex-1 inline-flex items-center justify-center gap-2 rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-400 px-4 text-sm font-semibold text-slate-800 transition-colors"
          >
            <Search className="h-4 w-4 text-orange-600" />
            Track Status
          </Link>
        </div>

        <div className="text-center pt-1">
          <Link
            href="/"
            className="animated-underline inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-orange-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Home
          </Link>
        </div>
      </BlurReveal>
    </main>
  );
}

export function RegistrationSuccessView({
  initialRegId,
}: {
  initialRegId: string;
}) {
  return (
    <MotionProvider>
      <ToastProvider>
        <SuccessInner initialRegId={initialRegId} />
      </ToastProvider>
    </MotionProvider>
  );
}
