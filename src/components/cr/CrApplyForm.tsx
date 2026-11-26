"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  UserPlus,
  Mail,
  KeyRound,
  Phone,
  Camera,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  Clock,
  Wallet,
  ShieldCheck,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import { BlurReveal } from "@/components/ui/motion-kit";

const PROGRAMS = [
  { value: "bscs", label: "BSCS (Hons)" },
  { value: "bsai", label: "BS Artificial Intelligence" },
  { value: "bsse", label: "BS Software Engineering" },
  { value: "bscys", label: "BS Cyber Security" },
];

const SEMESTERS = [1, 3, 5, 7];

export function CrApplyForm({
  adminContactPhone,
}: {
  adminContactPhone: string;
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"cr" | "gr">("cr");
  const [program, setProgram] = useState("bscs");
  const [semester, setSemester] = useState<number>(1);
  const [section, setSection] = useState<"A" | "B" | "C">("A");
  const [photo, setPhoto] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const availableSections: Array<"A" | "B" | "C"> =
    semester === 1 || semester === 3 ? ["A", "B", "C"] : ["A", "B"];

  function handleSemesterChange(val: number) {
    setSemester(val);
    if ((val === 5 || val === 7) && section === "C") {
      setSection("A");
    }
  }

  function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setError("Portrait photo must be 3 MB or smaller.");
      return;
    }
    setError(null);
    setPhoto(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!photo) {
      setError("Please upload a clear portrait photo (required for your pass card).");
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("fullName", fullName);
      fd.set("phone", phone);
      fd.set("email", email);
      fd.set("password", password);
      fd.set("role", role);
      fd.set("program", program);
      fd.set("semester", String(semester));
      fd.set("section", section);
      fd.set("photo", photo);

      const res = await fetch("/api/cr/apply", {
        method: "POST",
        body: fd,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        next?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Unable to submit application.");
        return;
      }

      router.push(data.next ?? "/cr/status");
      router.refresh();
    } catch {
      setError("Network error while submitting application.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <MotionProvider>
      <main className="relative min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 px-4 py-8 sm:px-6 lg:px-8">
        <BlurReveal className="relative z-10 mx-auto max-w-4xl space-y-6">
          {/* Header bar */}
          <div className="flex flex-wrap items-center justify-between gap-4">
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
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                  CR / GR Representative Registration
                </h1>
                <p className="text-xs text-slate-500">
                  Department of Computer Science · AWKUM Welcome &amp; Farewell 2026
                </p>
              </div>
            </div>
            <Link
              href="/cr/login"
              className="min-h-[44px] inline-flex items-center rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-400 px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 transition-colors"
            >
              Already applied? Sign In →
            </Link>
          </div>

          {/* 3-Step Approval & Fee Roadmap */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-orange-200 bg-white p-4 space-y-1.5 shadow-xs">
              <div className="flex items-center gap-2 text-orange-600 text-xs font-bold uppercase tracking-wider">
                <Clock className="h-4 w-4" />
                Step 1 · Waiting List
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Submit your class details &amp; portrait. Your account stays on
                the Waiting List until manually verified by Admin (
                <span className="font-mono-code text-orange-700 font-semibold">
                  {adminContactPhone}
                </span>
                ).
              </p>
            </div>

            <div className="rounded-2xl border border-[#e7dfd4] bg-white p-4 space-y-1.5 shadow-xs">
              <div className="flex items-center gap-2 text-amber-600 text-xs font-bold uppercase tracking-wider">
                <Wallet className="h-4 w-4" />
                Step 2 · Pay Your Fee
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Once approved, pay your own party fee first. This generates your
                personal QR Entry Pass &amp; verifies your account.
              </p>
            </div>

            <div className="rounded-2xl border border-[#e7dfd4] bg-white p-4 space-y-1.5 shadow-xs">
              <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold uppercase tracking-wider">
                <ShieldCheck className="h-4 w-4" />
                Step 3 · Cash Desk Opens
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                After fee confirmation, your CR/GR Cash Desk opens so you can
                register classmates who pay in cash.
              </p>
            </div>
          </div>

          {/* Application Form Card */}
          <form
            onSubmit={handleSubmit}
            className="rounded-3xl border border-[#e7dfd4] bg-white p-5 sm:p-8 shadow-xl space-y-6"
          >
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              >
                <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="cr-full-name"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Full Name (For Pass &amp; Roster)
                </label>
                <input
                  id="cr-full-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Muhammad Usman Khan"
                  className="w-full min-h-[48px] rounded-xl border border-[#dfd7cb] bg-white px-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cr-phone"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                >
                  WhatsApp / Mobile Number
                </label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="cr-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="03XXXXXXXXX"
                    className="w-full min-h-[48px] rounded-xl border border-[#dfd7cb] bg-white pl-10 pr-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="cr-email"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Email Address (For Login)
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="cr-email"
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
                  htmlFor="cr-password"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Create Password (Min 8 chars)
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    id="cr-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    className="w-full min-h-[48px] rounded-xl border border-[#dfd7cb] bg-white pl-10 pr-4 text-base text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Role + Program + Semester + Section */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <span className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2">
                  Role
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(["cr", "gr"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRole(r)}
                      className={`min-h-[48px] rounded-xl border text-sm font-bold uppercase transition-all cursor-pointer ${
                        role === r
                          ? "border-orange-500 bg-orange-600 text-white shadow-sm"
                          : "border-[#dfd7cb] bg-[#faf8f5] text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="cr-program"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Program
                </label>
                <select
                  id="cr-program"
                  value={program}
                  onChange={(e) => setProgram(e.target.value)}
                  className="w-full min-h-[48px] rounded-xl border border-[#dfd7cb] bg-white px-3.5 text-base text-slate-900 focus:border-orange-500 focus:outline-none"
                >
                  {PROGRAMS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="cr-semester"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Semester
                </label>
                <select
                  id="cr-semester"
                  value={semester}
                  onChange={(e) => handleSemesterChange(Number(e.target.value))}
                  className="w-full min-h-[48px] rounded-xl border border-[#dfd7cb] bg-white px-3.5 text-base text-slate-900 focus:border-orange-500 focus:outline-none"
                >
                  {SEMESTERS.map((s) => (
                    <option key={s} value={s}>
                      Semester {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="cr-section"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                >
                  Section
                </label>
                <select
                  id="cr-section"
                  value={section}
                  onChange={(e) => setSection(e.target.value as "A" | "B" | "C")}
                  className="w-full min-h-[48px] rounded-xl border border-[#dfd7cb] bg-white px-3.5 text-base text-slate-900 focus:border-orange-500 focus:outline-none"
                >
                  {availableSections.map((sec) => (
                    <option key={sec} value={sec}>
                      Section {sec}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Portrait Photo Upload */}
            <div className="rounded-2xl border border-dashed border-[#d9cfc1] bg-[#faf8f5] p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-4">
              <div className="h-20 w-20 rounded-full border-2 border-orange-400 bg-white overflow-hidden flex items-center justify-center shrink-0">
                {previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewUrl}
                    alt="Portrait preview"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Camera className="h-7 w-7 text-slate-400" />
                )}
              </div>

              <div className="flex-1 text-center sm:text-left space-y-1">
                <p className="text-sm font-semibold text-slate-900">
                  Your Portrait Photo (Required for Your Pass Card)
                </p>
                <p className="text-xs text-slate-500">
                  Clear front-facing photo (JPG, PNG, or WebP · Max 3 MB). Stored
                  in private encrypted storage for your own Welcome &amp; Farewell
                  pass.
                </p>
              </div>

              <label className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-orange-300 bg-orange-50 hover:bg-orange-100 px-4 py-2.5 text-sm font-semibold text-orange-700 cursor-pointer shrink-0">
                {photo ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    Change Photo
                  </>
                ) : (
                  <>
                    <Camera className="h-4 w-4" />
                    Upload Portrait
                  </>
                )}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoChange}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-3 border-t border-[#efe9e0]">
              <p className="text-xs text-slate-500 text-center sm:text-left">
                Need urgent manual approval? Contact Admin:{" "}
                <a
                  href={`tel:${adminContactPhone}`}
                  className="font-mono-code text-orange-700 font-semibold hover:underline"
                >
                  {adminContactPhone}
                </a>
              </p>

              <button
                type="submit"
                disabled={submitting}
                className="w-full sm:w-auto min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 active:scale-[0.97] disabled:opacity-60 px-5 py-3 text-sm sm:text-base font-semibold text-white shadow-sm shadow-orange-600/20 whitespace-nowrap cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                    Submitting...
                  </>
                ) : (
                  <>
                    <UserPlus className="h-4 w-4 shrink-0" />
                    Submit &amp; Join Waitlist
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </>
                )}
              </button>
            </div>
          </form>
        </BlurReveal>
      </main>
    </MotionProvider>
  );
}
