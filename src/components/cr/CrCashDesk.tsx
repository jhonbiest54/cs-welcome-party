"use client";

import { useState } from "react";
import Image from "next/image";
import {
  Banknote,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Lock,
  LogOut,
  Users,
  AlertCircle,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { BlurReveal, copyToClipboard } from "@/components/ui/motion-kit";
import { Button, Input, ToastProvider, useToast } from "@/components/ui";
import { compressImageClient } from "@/lib/client/compress-image";
import { normalizePakPhone } from "@/lib/validation/upload";

interface CrCashDeskProps {
  staffName: string;
  role: "cr" | "gr";
  assignedProgram: string;
  assignedSemester: number;
  assignedSection: string;
  feeAmount: number;
  cashOpen: boolean;
  initialCount: number;
  initialTotalCash: number;
}

function CashDeskInner({
  staffName,
  role,
  assignedProgram,
  assignedSemester,
  assignedSection,
  feeAmount,
  cashOpen,
  initialCount,
  initialTotalCash,
}: CrCashDeskProps) {
  const { pushToast } = useToast();

  const [count, setCount] = useState(initialCount);
  const [totalCash, setTotalCash] = useState(initialTotalCash);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState<{
    regId: string;
    studentName: string;
    hasPhoto: boolean;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  async function handlePhotoUpload(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploadingPhoto(true);
    try {
      const compressed = await compressImageClient(file, {
        maxLongEdge: 720,
        quality: 0.72,
        centerFace: true,
      });
      const fd = new FormData();
      fd.set("purpose", "photo");
      fd.set("file", compressed);

      const res = await fetch("/api/upload-url", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json()) as {
        ok?: boolean;
        path?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.path) {
        const msg = json.error ?? "Photo upload failed.";
        setError(msg);
        pushToast(msg, "error");
        return;
      }

      setPhotoPath(json.path);
      setPhotoPreview(URL.createObjectURL(compressed));
      pushToast("Student portrait attached", "success");
    } catch {
      setError("Network error uploading photo.");
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 3) {
      setError("Enter student full name (at least 3 characters).");
      return;
    }
    if (!normalizePakPhone(phone)) {
      setError("Enter a valid Pakistani mobile number (e.g. 03001234567).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/cr/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          photoPath,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        regId?: string;
        hasPhoto?: boolean;
        stats?: { count: number; totalCash: number };
        error?: string;
      };

      if (!res.ok || !json.ok || !json.regId) {
        const msg = json.error ?? "Unable to record cash entry.";
        setError(msg);
        pushToast(msg, "error");
        return;
      }

      if (json.stats) {
        setCount(json.stats.count);
        setTotalCash(json.stats.totalCash);
      }

      setLastSubmitted({
        regId: json.regId,
        studentName: fullName.trim(),
        hasPhoto: Boolean(json.hasPhoto),
      });
      setCopied(false);

      // Reset form cleanly for fast next student entry
      setFullName("");
      setPhone("");
      setEmail("");
      setPhotoPath(null);
      setPhotoPreview(null);
      pushToast(`Recorded ${json.regId}`, "success");
    } catch {
      setError("Network error submitting cash entry.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyRegId() {
    if (!lastSubmitted) return;
    const ok = await copyToClipboard(lastSubmitted.regId);
    if (ok) {
      setCopied(true);
      pushToast("Reg ID copied", "success");
      setTimeout(() => setCopied(false), 1800);
    }
  }

  const classLabel = `${assignedProgram.toUpperCase()} · Sem ${assignedSemester} · Sec ${assignedSection}`;

  return (
    <div className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 pb-10">
      {/* Clean Distraction-Free Header (Zero Admin/Roster Links) */}
      <header className="sticky top-0 z-30 border-b border-[#e8e0d4] bg-[#faf8f5]/92 backdrop-blur-xl">
        <div className="mx-auto max-w-2xl px-4 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-white p-1 ring-1 ring-orange-200 flex items-center justify-center shrink-0">
              <Image
                src="/images/brand/cs-awkum-badge.webp"
                alt="AWKUM CS Crest"
                width={32}
                height={32}
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {staffName}
                </p>
                <span className="rounded-md bg-orange-100 border border-orange-200 px-1.5 py-0.5 font-mono-code text-[10px] font-bold uppercase text-orange-700 shrink-0">
                  {role}
                </span>
              </div>
              <p className="font-mono-code text-[11px] text-slate-600 truncate">
                {classLabel}
              </p>
            </div>
          </div>

          <form action="/api/auth/logout" method="POST">
            <button
              type="submit"
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-[#dfd7cb] bg-white hover:border-slate-400 px-3 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-6 space-y-5">
        {/* Two Compact Side-by-Side KPI Tiles (Own Count & Own Cash Only) */}
        <BlurReveal className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-[#e7dfd4] bg-white p-4 shadow-xs space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <Users className="h-3.5 w-3.5 text-orange-600 shrink-0" />
              <span className="truncate">Students</span>
            </div>
            <p className="font-mono-code text-2xl sm:text-3xl font-extrabold text-slate-900">
              {count}
            </p>
          </div>

          <div className="rounded-2xl border border-orange-200 bg-white p-4 shadow-xs space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <Banknote className="h-3.5 w-3.5 text-orange-600 shrink-0" />
              <span>Total Cash</span>
            </div>
            <p className="font-mono-code text-xl sm:text-3xl font-extrabold text-orange-600 truncate">
              {totalCash.toLocaleString()} <span className="text-xs font-bold">PKR</span>
            </p>
          </div>
        </BlurReveal>

        {/* Immediate Confirmation Feedback Banner */}
        {lastSubmitted && (
          <div
            role="status"
            className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 space-y-2.5 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold text-emerald-950">
                    Submitted! Reg ID{" "}
                    <span className="font-mono-code">{lastSubmitted.regId}</span>{" "}
                    recorded
                  </p>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Student: <strong>{lastSubmitted.studentName}</strong> ·{" "}
                    {feeAmount} PKR Cash
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCopyRegId}
                className="min-h-[38px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 shrink-0 cursor-pointer"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copied ? "Copied" : "Copy ID"}
              </button>
            </div>

            {!lastSubmitted.hasPhoto && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                No photo uploaded — ask the student to upload their portrait at{" "}
                <span className="font-mono-code font-semibold">/status</span>{" "}
                before admin pass approval.
              </p>
            )}
          </div>
        )}

        {/* Fast Single-Screen Cash Entry Form */}
        <BlurReveal delay={0.05}>
          <form
            onSubmit={handleSubmit}
            className="rounded-3xl border border-[#e7dfd4] bg-white p-5 sm:p-7 shadow-xl space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#efe9e0]">
              <div>
                <span className="font-mono-code text-[11px] uppercase tracking-wider text-orange-600 font-semibold">
                  Fast Cash Intake
                </span>
                <h1 className="text-lg sm:text-xl font-bold text-slate-900">
                  Register Cash Student
                </h1>
              </div>

              <span className="rounded-full bg-orange-50 border border-orange-200 px-3 py-1 font-mono-code text-xs font-bold text-orange-700">
                Fee: {feeAmount} PKR
              </span>
            </div>

            {!cashOpen && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                Cash submissions are currently closed by an administrator.
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              >
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <Input
              label="Student Full Name"
              name="fullName"
              required
              value={fullName}
              onChange={(e) => {
                setError(null);
                setFullName(e.target.value);
              }}
              placeholder="e.g. Hamza Khan"
            />

            <Input
              label="Student Mobile Number"
              name="phone"
              type="tel"
              required
              value={phone}
              onChange={(e) => {
                setError(null);
                setPhone(e.target.value);
              }}
              placeholder="03XXXXXXXXX"
              hint="Student uses this mobile + Reg ID on /status"
            />

            <Input
              label="Student Email (Optional)"
              name="email"
              type="email"
              value={email}
              onChange={(e) => {
                setError(null);
                setEmail(e.target.value);
              }}
              placeholder="student@gmail.com"
            />

            {/* Locked Assigned Program / Semester / Section */}
            <div className="rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Locked Class / Section
                </p>
                <p className="font-mono-code text-sm font-bold text-slate-900 mt-0.5">
                  {classLabel}
                </p>
              </div>
              <Lock className="h-4 w-4 text-orange-600 shrink-0" />
            </div>

            {/* Optional Student Portrait Upload (Camera or Gallery) */}
            <div className="rounded-2xl border border-dashed border-[#d9cfc1] bg-[#faf8f5] p-3.5 space-y-3">
              <div className="flex items-center gap-3.5">
                <div className="h-14 w-14 rounded-full border-2 border-orange-300 bg-white overflow-hidden flex items-center justify-center shrink-0">
                  {photoPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photoPreview}
                      alt="Student portrait preview"
                      className="h-full w-full object-cover object-[50%_22%]"
                    />
                  ) : (
                    <Camera className="h-5 w-5 text-slate-400" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-slate-900">
                    Student Portrait (Optional)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Auto face-centered &amp; compressed. Skip if busy.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-orange-300 bg-white hover:bg-orange-50 px-3 text-xs font-semibold text-orange-700 cursor-pointer whitespace-nowrap">
                  {uploadingPhoto ? (
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  ) : (
                    <Camera className="h-4 w-4 shrink-0" />
                  )}
                  Take Photo
                  <input
                    type="file"
                    accept="image/*"
                    capture="user"
                    disabled={uploadingPhoto}
                    onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                    className="sr-only"
                  />
                </label>

                <label className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-300 px-3 text-xs font-semibold text-slate-700 cursor-pointer whitespace-nowrap">
                  {uploadingPhoto ? (
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  ) : (
                    <Camera className="h-4 w-4 shrink-0 text-orange-600" />
                  )}
                  {photoPath ? "Replace Gallery" : "From Gallery"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingPhoto}
                    onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <Button
              type="submit"
              size="lg"
              loading={submitting}
              disabled={!cashOpen || uploadingPhoto}
              className="w-full"
            >
              Submit Cash Entry ({feeAmount} PKR)
            </Button>
          </form>
        </BlurReveal>
      </main>
    </div>
  );
}

export function CrCashDesk(props: CrCashDeskProps) {
  return (
    <MotionProvider>
      <ToastProvider>
        <CashDeskInner {...props} />
      </ToastProvider>
    </MotionProvider>
  );
}
