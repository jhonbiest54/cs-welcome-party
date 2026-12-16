"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Turnstile } from "@marsidev/react-turnstile";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  Clock,
  HelpCircle,
  Megaphone,
  MessageSquarePlus,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Volume2,
  VolumeX,
  XCircle,
} from "lucide-react";
import { Button, Card, Input, Modal, Select, ToastProvider, useToast } from "@/components/ui";
import { CsLogoFrame } from "@/components/brand/CsLogo";
import { compressImageClient } from "@/lib/client/compress-image";
import {
  attachServiceWorkerToneListener,
  enableBrowserNotifications,
  ensureWebPushSubscription,
  getBrowserNotificationPref,
  isBrowserNotificationSupported,
  registerNotificationServiceWorker,
} from "@/lib/client/browser-notify";
import {
  isNotificationSoundMuted,
  playNotificationTone,
  setNotificationSoundMuted,
  unlockNotificationAudio,
} from "@/lib/client/notify-sound";
import type { PublicStatusPayload } from "@/lib/status/lookup";
import { ApprovedPassPreview } from "./ApprovedPassPreview";

const STUDENT_NOTIFY_PREF_KEY = "awkum_student_browser_notify";

interface StudentPortalAnnouncement {
  id: string;
  title: string;
  message: string;
  priority: "normal" | "urgent";
  createdAt: string;
}

interface StudentPortalCampaign {
  active: boolean;
  headline: string;
  body: string;
  ctaLabel: string;
}

function formatDisplayDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return raw;
  try {
    return new Intl.DateTimeFormat("en-PK", {
      timeZone: "Asia/Karachi",
      dateStyle: "medium",
    }).format(new Date(parsed));
  } catch {
    return raw;
  }
}

function getPaymentSummaryText(result: PublicStatusPayload): string {
  if (result.status === "approved") {
    return "Payment Confirmed & Verified";
  }
  if (result.status === "rejected") {
    return "Payment Not Confirmed";
  }
  if (result.status === "resubmit") {
    return "Correction Required on Payment Details";
  }
  if (result.payMethod === "cash") {
    return "Registration Submitted · Cash Pending CR Handover / Admin Confirmation";
  }
  return result.trxId
    ? "Payment Submitted · Pending Admin Verification"
    : "Registration Submitted · Payment Pending";
}

const TURNSTILE_SITE_KEY =
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";

const STATUS_META = {
  pending: {
    label: "Pending Verification",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    icon: Clock,
  },
  approved: {
    label: "Approved & Pass Active",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
    icon: CheckCircle2,
  },
  resubmit: {
    label: "Action Required — Resubmit",
    badgeClass: "border-orange-300 bg-orange-50 text-orange-800",
    icon: AlertTriangle,
  },
  rejected: {
    label: "Registration Rejected",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-800",
    icon: XCircle,
  },
} as const;

export function StatusPortal({ initialRegId = "" }: { initialRegId?: string }) {
  return (
    <ToastProvider>
      <StatusPortalInner initialRegId={initialRegId} />
    </ToastProvider>
  );
}

function StatusPortalInner({ initialRegId = "" }: { initialRegId?: string }) {
  const { pushToast } = useToast();
  // Lookup state
  const [regId, setRegId] = useState(initialRegId.toUpperCase());
  const [phone, setPhone] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicStatusPayload | null>(null);

  // Resubmit state
  const [resubmitTrxId, setResubmitTrxId] = useState("");
  const [resubmitPayerName, setResubmitPayerName] = useState("");
  const [resubmitPayerRef, setResubmitPayerRef] = useState("");
  const [resubmitReceiptFile, setResubmitReceiptFile] = useState<File | null>(
    null
  );
  const [resubmitLoading, setResubmitLoading] = useState(false);
  const [resubmitError, setResubmitError] = useState<string | null>(null);

  // Forgot Reg ID modal state
  const [recoverOpen, setRecoverOpen] = useState(false);
  const [recoverFullName, setRecoverFullName] = useState("");
  const [recoverPhone, setRecoverPhone] = useState("");
  const [recoverLoading, setRecoverLoading] = useState(false);
  const [recoverError, setRecoverError] = useState<string | null>(null);
  const [recoveredId, setRecoveredId] = useState<string | null>(null);

  // Student feedback state
  const [fbName, setFbName] = useState("");
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const [enablingAlerts, setEnablingAlerts] = useState(false);
  const [portalCampaign, setPortalCampaign] =
    useState<StudentPortalCampaign | null>(null);
  const [portalAnnouncements, setPortalAnnouncements] = useState<
    StudentPortalAnnouncement[]
  >([]);

  useEffect(() => {
    setSoundMuted(isNotificationSoundMuted());
    const permGranted =
      typeof Notification !== "undefined" &&
      Notification.permission === "granted";
    setAlertsEnabled(
      permGranted && getBrowserNotificationPref(STUDENT_NOTIFY_PREF_KEY)
    );
    void registerNotificationServiceWorker();
    const detachTone = attachServiceWorkerToneListener();

    let cancelled = false;
    fetch("/api/student-portal", { cache: "no-store" })
      .then((r) => r.json())
      .then(
        (json: {
          ok?: boolean;
          campaign?: StudentPortalCampaign | null;
          announcements?: StudentPortalAnnouncement[];
        }) => {
          if (cancelled || !json?.ok) return;
          if (json.campaign?.active) setPortalCampaign(json.campaign);
          if (Array.isArray(json.announcements)) {
            setPortalAnnouncements(json.announcements);
          }
        }
      )
      .catch(() => {});

    return () => {
      cancelled = true;
      detachTone();
    };
  }, []);

  async function handleEnableStudentAlerts() {
    unlockNotificationAudio();
    if (!isBrowserNotificationSupported()) {
      pushToast("Browser notifications are not supported on this device.", "error");
      return;
    }
    setEnablingAlerts(true);
    try {
      const res = await enableBrowserNotifications(STUDENT_NOTIFY_PREF_KEY);
      if (!res.ok) {
        pushToast(res.reason ?? "Could not enable notifications.", "error");
        return;
      }
      setAlertsEnabled(true);
      await ensureWebPushSubscription({
        scope: "student",
        regId: regId.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      playNotificationTone(true);
      pushToast(
        "Background alerts enabled! You will be notified of pass & portal updates.",
        "success"
      );
    } finally {
      setEnablingAlerts(false);
    }
  }

  function handleToggleSoundMute() {
    unlockNotificationAudio();
    const next = !soundMuted;
    setSoundMuted(next);
    setNotificationSoundMuted(next);
    if (!next) {
      playNotificationTone(true);
    }
  }
  const [fbRegId, setFbRegId] = useState("");
  const [fbCategory, setFbCategory] = useState<
    "registration" | "payment" | "pass" | "general"
  >("registration");
  const [fbMessage, setFbMessage] = useState("");
  const [fbSubmitting, setFbSubmitting] = useState(false);
  const [fbDone, setFbDone] = useState(false);

  async function handleFeedbackSubmit(e: FormEvent) {
    e.preventDefault();
    if (!fbName.trim()) {
      pushToast("Please enter your full name.", "error");
      return;
    }
    if (fbMessage.trim().length < 8) {
      pushToast("Please enter at least 8 characters describing your issue.", "error");
      return;
    }
    setFbSubmitting(true);
    try {
      const res = await fetch("/api/student-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fbName.trim(),
          regId: (fbRegId || result?.regId || "").trim() || undefined,
          category: fbCategory,
          message: fbMessage.trim(),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        pushToast(json?.error ?? "Could not submit feedback.", "error");
        return;
      }
      setFbDone(true);
      setFbMessage("");
      pushToast("Feedback sent to Administration!", "success");
    } catch {
      pushToast("Network error submitting feedback.", "error");
    } finally {
      setFbSubmitting(false);
    }
  }

  function syncResubmitDefaults(payload: PublicStatusPayload) {
    setResubmitTrxId(payload.trxId ?? "");
    setResubmitPayerName(payload.payerName ?? "");
    setResubmitPayerRef(payload.payerRef ?? "");
    setResubmitReceiptFile(null);
    setResubmitError(null);
  }

  async function runStatusLookup(targetRegId: string, targetPhone: string) {
    setLookupError(null);
    setLookupLoading(true);
    try {
      const res = await fetch("/api/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          regId: targetRegId,
          phone: targetPhone,
          turnstileToken,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; registration?: PublicStatusPayload; error?: string }
        | null;

      if (!res.ok || !json?.ok || !json.registration) {
        setResult(null);
        setLookupError(
          json?.error ??
            "No registration matched that Reg ID and mobile number."
        );
        return;
      }

      setResult(json.registration);
      syncResubmitDefaults(json.registration);
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        void ensureWebPushSubscription({
          scope: "student",
          regId: json.registration.regId,
          phone: phone.trim(),
        });
      }
    } catch {
      setLookupError("Network error while checking status. Please try again.");
    } finally {
      setLookupLoading(false);
    }
  }

  async function handleLookupSubmit(e: FormEvent) {
    e.preventDefault();
    await runStatusLookup(regId, phone);
  }

  async function handleResubmitSubmit(e: FormEvent) {
    e.preventDefault();
    if (!result) return;

    setResubmitError(null);
    setResubmitLoading(true);
    try {
      const form = new FormData();
      form.append("regId", result.regId);
      form.append("phone", phone);
      form.append("turnstileToken", turnstileToken);

      if (result.payMethod !== "cash") {
        form.append("trxId", resubmitTrxId);
        form.append("payerName", resubmitPayerName);
        form.append("payerRef", resubmitPayerRef);

        if (resubmitReceiptFile) {
          const compressedReceipt = await compressImageClient(
            resubmitReceiptFile,
            {
              maxLongEdge: 1080,
              quality: 0.72,
            }
          );
          form.append("receipt", compressedReceipt);
        }
      }

      const res = await fetch("/api/status/resubmit", {
        method: "POST",
        body: form,
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; registration?: PublicStatusPayload; error?: string }
        | null;

      if (!res.ok || !json?.ok || !json.registration) {
        setResubmitError(json?.error ?? "Could not save resubmission.");
        return;
      }

      setResult(json.registration);
      syncResubmitDefaults(json.registration);
      pushToast(
        "Resubmitted! Your updated details are back in the review queue.",
        "success"
      );
    } catch {
      setResubmitError("Network error saving resubmission. Please try again.");
    } finally {
      setResubmitLoading(false);
    }
  }

  async function handleRecoverSubmit(e: FormEvent) {
    e.preventDefault();
    setRecoverError(null);
    setRecoveredId(null);
    setRecoverLoading(true);
    try {
      const res = await fetch("/api/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: recoverFullName,
          phone: recoverPhone,
          turnstileToken,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; regId?: string; error?: string }
        | null;

      if (!res.ok || !json?.ok || !json.regId) {
        setRecoverError(
          json?.error ?? "No matching registration found for those details."
        );
        return;
      }

      setRecoveredId(json.regId);
    } catch {
      setRecoverError("Network error while recovering ID. Please try again.");
    } finally {
      setRecoverLoading(false);
    }
  }

  const statusMeta = result
    ? result.status === "approved" && !result.event.passesEnabled
      ? {
          ...STATUS_META.approved,
          label: "Verified & Approved",
        }
      : STATUS_META[result.status]
    : null;
  const StatusIcon = statusMeta?.icon ?? Clock;

  return (
    <main className="min-h-[100dvh] overflow-x-clip bg-[#faf8f5] bg-pass-grid text-slate-900 pb-12">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 pt-5 sm:pt-8 space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <Link href="/" className="inline-flex items-center shrink-0" aria-label="AWKUM CS Home">
              <CsLogoFrame size="sm" alt="AWKUM CS Department Logo" priority />
            </Link>
            <Link
              href="/"
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-[#e7dfd4] bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              Home
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleSoundMute}
              title={soundMuted ? "Unmute notification tone" : "Mute notification tone"}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-[#e7dfd4] bg-white px-3 text-xs font-semibold text-slate-700 hover:border-orange-300 cursor-pointer"
            >
              {soundMuted ? (
                <VolumeX className="h-4 w-4 text-slate-400" />
              ) : (
                <Volume2 className="h-4 w-4 text-orange-600" />
              )}
              <span className="hidden sm:inline">
                {soundMuted ? "Sound Off" : "Tone On"}
              </span>
            </button>
            <button
              type="button"
              disabled={enablingAlerts}
              onClick={() => void handleEnableStudentAlerts()}
              className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors cursor-pointer ${
                alertsEnabled
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100"
              }`}
            >
              <Bell className="h-3.5 w-3.5" />
              {enablingAlerts
                ? "Enabling..."
                : alertsEnabled
                  ? "Alerts Active"
                  : "Enable Alerts"}
            </button>
          </div>
        </div>

        {/* Active Student Campaign & Announcements */}
        {(portalCampaign || portalAnnouncements.length > 0) && (
          <div className="space-y-3">
            {portalCampaign && (
              <div className="rounded-2xl border border-orange-200 bg-gradient-to-r from-orange-50 via-amber-50/70 to-white p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-orange-700 flex items-center gap-1.5">
                    <Megaphone className="h-3.5 w-3.5" />
                    {portalCampaign.headline}
                  </p>
                  <p className="text-xs sm:text-sm text-slate-700">
                    {portalCampaign.body}
                  </p>
                </div>
                {portalCampaign.ctaLabel && (
                  <button
                    type="button"
                    onClick={() => {
                      const el = document.getElementById("status-lookup-form");
                      el?.scrollIntoView({ behavior: "smooth", block: "center" });
                    }}
                    className="inline-flex items-center rounded-xl bg-[#ea580c] hover:bg-[#f97316] px-3 py-1.5 text-xs font-bold text-white shrink-0 self-start sm:self-center cursor-pointer transition-colors"
                  >
                    {portalCampaign.ctaLabel}
                  </button>
                )}
              </div>
            )}

            {portalAnnouncements.length > 0 && (
              <Card className="p-4 space-y-2.5">
                <p className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Bell className="h-3.5 w-3.5 text-orange-600" />
                  Latest Student Notices ({portalAnnouncements.length})
                </p>
                <div className="space-y-2">
                  {portalAnnouncements.slice(0, 3).map((a) => (
                    <div
                      key={a.id}
                      className={`rounded-xl border px-3 py-2.5 text-xs ${
                        a.priority === "urgent"
                          ? "border-rose-200 bg-rose-50/70"
                          : "border-[#ede4d8] bg-[#faf7f2]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-slate-900">{a.title}</p>
                        {a.priority === "urgent" && (
                          <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[9px] font-extrabold uppercase text-white">
                            Urgent
                          </span>
                        )}
                      </div>
                      <p className="text-slate-700 mt-1 whitespace-pre-line">
                        {a.message}
                      </p>
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        )}

        {/* Page Header + Lookup Card */}
        <Card className="p-5 sm:p-7 space-y-5">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 font-mono-code text-xs font-semibold text-orange-700">
              <Search className="h-3.5 w-3.5" />
              REGISTRATION &amp; VERIFICATION STATUS
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
              Check Your Registration Status
            </h1>
            <p className="text-sm text-slate-600">
              Enter your Registration ID and registered mobile number to check
              your verification status and payment confirmation.
            </p>
          </div>

          <form id="status-lookup-form" onSubmit={handleLookupSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="Registration ID"
                name="regId"
                placeholder="AWKUM-CS-2026-1234"
                value={regId}
                onChange={(e) => setRegId(e.target.value.toUpperCase())}
                required
                autoComplete="off"
              />
              <Input
                label="Registered Mobile Number"
                name="phone"
                type="tel"
                inputMode="tel"
                placeholder="03001234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>

            {TURNSTILE_SITE_KEY && (
              <div className="pt-1 max-w-full overflow-x-auto">
                <Turnstile
                  siteKey={TURNSTILE_SITE_KEY}
                  onSuccess={(token) => setTurnstileToken(token)}
                  onExpire={() => setTurnstileToken("")}
                />
              </div>
            )}

            {lookupError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800"
              >
                {lookupError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full sm:w-auto sm:min-w-[220px]"
                loading={lookupLoading}
              >
                <Search className="h-4 w-4" />
                Check Pass Status
              </Button>

              <button
                type="button"
                onClick={() => {
                  setRecoverError(null);
                  setRecoveredId(null);
                  setRecoverOpen(true);
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-orange-700 hover:text-orange-600 px-2"
              >
                <HelpCircle className="h-4 w-4" />
                Forgot Reg ID?
              </button>
            </div>
          </form>
        </Card>

        {/* Results Split */}
        {result && statusMeta && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Status, Missing Photo Upload, Resubmit */}
            <div className="lg:col-span-7 space-y-5">
              <Card className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono-code text-xs font-semibold text-slate-500 uppercase">
                      {result.regId}
                    </p>
                    <h2 className="text-xl font-extrabold text-slate-900 mt-0.5">
                      {result.fullName}
                    </h2>
                    <p className="text-sm text-slate-600">
                      {result.program.toUpperCase()} · Semester {result.semester}{" "}
                      · Section {result.section}
                    </p>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold ${statusMeta.badgeClass}`}
                  >
                    <StatusIcon className="h-4 w-4" />
                    {statusMeta.label}
                  </span>
                </div>

                {/* Details Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Payment Method</p>
                    <p className="font-semibold text-slate-900 uppercase">
                      {result.payMethod}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Fee Amount</p>
                    <p className="font-semibold text-slate-900">
                      {result.amount.toLocaleString()} PKR
                    </p>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <p className="text-xs text-slate-500">Verification</p>
                    <p className="font-semibold text-slate-900">
                      {result.status === "approved"
                        ? "Verified"
                        : result.status === "rejected"
                          ? "Not Approved"
                          : result.status === "resubmit"
                            ? "Needs Update"
                            : "Pending"}
                    </p>
                  </div>
                </div>

                {/* Status-specific guidance */}
                {result.status === "pending" && (() => {
                  const submittedMs = Date.parse(result.createdAt);
                  const isDelayedOver2h =
                    Number.isFinite(submittedMs) &&
                    Date.now() - submittedMs >= 2 * 60 * 60 * 1000;
                  return (
                    <div
                      className={`rounded-2xl border p-4 text-sm space-y-1 ${
                        isDelayedOver2h
                          ? "border-orange-300 bg-orange-50/80 text-orange-950"
                          : "border-amber-200 bg-amber-50/70 text-amber-900"
                      }`}
                    >
                      <p className="font-bold">
                        {isDelayedOver2h
                          ? "Verification In Queue · Thank You for Your Patience"
                          : result.payMethod === "cash"
                            ? "Registration Submitted · Awaiting Payment Confirmation"
                            : "Payment Request Received · Verification in Progress"}
                      </p>
                      <p>
                        {isDelayedOver2h
                          ? "Thank you for your patience — your verification is still in queue and will be completed shortly."
                          : result.payMethod === "cash"
                            ? "Your registration is recorded. Once your cash fee is handed over through your CR/GR and confirmed by Admin, your status will update to Verified."
                            : "Your registration and payment details have been received. Once Admin verifies your payment, your status will update to Verified."}
                      </p>
                    </div>
                  );
                })()}

                {result.status === "approved" && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900 space-y-1">
                    <p className="font-bold flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-emerald-700" />
                      {result.event.passesEnabled
                        ? "Pass Approved for Gate Entry"
                        : "Registration & Payment Verified"}
                    </p>
                    <p>
                      {!result.event.passesEnabled
                        ? "Your registration and fee have been verified and approved. Entry passes are currently turned off by Admin and will be released once registrations close."
                        : result.pass?.checkedIn
                          ? "Status: Already Checked In at event gate."
                          : "Download your PNG pass and bring it on your phone (brightness high) at the entrance."}
                    </p>
                  </div>
                )}

                {result.status === "rejected" && (
                  <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 space-y-2">
                    <p className="font-bold">Rejection Reason</p>
                    <p>
                      {result.rejectReason ||
                        "Your submission could not be verified."}
                    </p>
                    <p className="text-xs text-rose-800 flex items-center gap-1.5 pt-1">
                      <Phone className="h-3.5 w-3.5" />
                      Need help? Contact admin at{" "}
                      <span className="font-mono-code font-bold">
                        {result.event.adminContactPhone}
                      </span>
                    </p>
                  </div>
                )}

                {result.status === "resubmit" && (
                  <div className="rounded-2xl border border-orange-300 bg-orange-50 p-4 text-sm text-orange-950 space-y-1">
                    <p className="font-bold">Admin Feedback (Please Correct)</p>
                    <p>
                      {result.rejectReason ||
                        "Please update your flagged details and resubmit below."}
                    </p>
                  </div>
                )}
              </Card>

              {/* Resubmit Flow */}
              {result.status === "resubmit" && (
                <Card className="p-5 sm:p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <RefreshCw className="h-5 w-5 text-orange-600" />
                    <h3 className="text-lg font-extrabold text-slate-900">
                      Correct &amp; Resubmit Details
                    </h3>
                  </div>

                  <form onSubmit={handleResubmitSubmit} className="space-y-4">
                    {result.payMethod !== "cash" && (
                      <>
                        <Input
                          label="Transaction / Reference ID"
                          value={resubmitTrxId}
                          onChange={(e) => setResubmitTrxId(e.target.value)}
                          placeholder={
                            result.payMethod === "easypaisa"
                              ? "11-digit Easypaisa TRX ID"
                              : result.payMethod === "jazzcash"
                                ? "JazzCash Transaction ID (TID)"
                                : "Bank Reference ID"
                          }
                          required
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <Input
                            label="Sender Account Name"
                            value={resubmitPayerName}
                            onChange={(e) =>
                              setResubmitPayerName(e.target.value)
                            }
                            required
                          />
                          <Input
                            label="Sender Last 4 Digits"
                            value={resubmitPayerRef}
                            onChange={(e) =>
                              setResubmitPayerRef(
                                e.target.value.replace(/\D/g, "").slice(0, 4)
                              )
                            }
                            inputMode="numeric"
                            maxLength={4}
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                            Updated Payment Receipt (Optional if unchanged)
                          </label>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) =>
                              setResubmitReceiptFile(e.target.files?.[0] ?? null)
                            }
                            className="block w-full text-sm text-slate-700 file:mr-4 file:min-h-[44px] file:rounded-xl file:border-0 file:bg-slate-100 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-slate-800 hover:file:bg-slate-200 cursor-pointer"
                          />
                        </div>
                      </>
                    )}

                    {resubmitError && (
                      <p
                        role="alert"
                        className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
                      >
                        {resubmitError}
                      </p>
                    )}

                    <Button
                      type="submit"
                      variant="primary"
                      size="lg"
                      className="w-full"
                      loading={resubmitLoading}
                    >
                      Submit Updated Registration
                    </Button>
                  </form>
                </Card>
              )}
            </div>

            {/* Right Column: Approved 3D-Tilt Pass OR Summary Preview */}
            <div className="lg:col-span-5">
              {result.status === "approved" && result.pass ? (
                <ApprovedPassPreview data={result} />
              ) : (
                <Card className="p-5 sm:p-6 space-y-4">
                  <p className="font-mono-code text-xs font-semibold text-orange-700 uppercase">
                    Verification &amp; Registration Summary
                  </p>
                  <div className="flex items-center gap-3.5">
                    <div className="h-12 w-12 rounded-2xl border border-orange-200 bg-orange-50 text-orange-700 flex items-center justify-center shrink-0">
                      <StatusIcon className="h-6 w-6" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        {result.fullName}
                      </p>
                      <p className="font-mono-code text-xs text-slate-600">
                        {result.regId}
                      </p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] p-3 text-xs space-y-1.5">
                    <p className="text-slate-700">
                      <span className="font-semibold text-slate-900">
                        Verification:
                      </span>{" "}
                      {statusMeta.label}
                    </p>
                    <p className="text-slate-700">
                      <span className="font-semibold text-slate-900">
                        Payment Status:
                      </span>{" "}
                      {getPaymentSummaryText(result)}
                    </p>
                    {formatDisplayDate(result.createdAt) && (
                      <p className="text-slate-700">
                        <span className="font-semibold text-slate-900">
                          Submitted On:
                        </span>{" "}
                        {formatDisplayDate(result.createdAt)}
                      </p>
                    )}
                  </div>
                  <div className="border-t border-[#ede4d8] pt-3 text-xs text-slate-600 space-y-1">
                    <p>
                      <span className="font-semibold text-slate-800">
                        Event:
                      </span>{" "}
                      {result.event.title}
                    </p>
                    <p>
                      <span className="font-semibold text-slate-800">
                        Venue &amp; Date:
                      </span>{" "}
                      {result.event.venue || result.event.eventDate
                        ? [
                            result.event.venue,
                            formatDisplayDate(result.event.eventDate),
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : "Venue & date to be announced"}
                    </p>
                  </div>
                </Card>
              )}
            </div>
          </div>
        )}

        {/* Student Feedback & Issue Submission Card */}
        <Card className="p-5 sm:p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <MessageSquarePlus className="w-5 h-5 text-orange-600" />
              <span>Need Help? Submit Feedback or Report an Issue</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Facing trouble with registration, payment verification, or pass status? Send a quick note to the Administration team.
            </p>
          </div>

          {fbDone ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <span>
                Thank you! Your message has been received by the Admin team.
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setFbDone(false)}
              >
                Send Another
              </Button>
            </div>
          ) : (
            <form onSubmit={handleFeedbackSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  label="Your Full Name"
                  value={fbName}
                  onChange={(e) => setFbName(e.target.value)}
                  placeholder="e.g. Ayesha Khan"
                  required
                />
                <Input
                  label="Reg ID (Optional)"
                  value={fbRegId}
                  onChange={(e) => setFbRegId(e.target.value.toUpperCase())}
                  placeholder="AWKUM-CS-2026-..."
                />
                <Select
                  label="Category"
                  value={fbCategory}
                  onChange={(e) =>
                    setFbCategory(
                      e.target.value as
                        | "registration"
                        | "payment"
                        | "pass"
                        | "general"
                    )
                  }
                >
                  <option value="registration">Registration Issue</option>
                  <option value="payment">Payment / Verification</option>
                  <option value="pass">Pass / Entry Query</option>
                  <option value="general">General Feedback</option>
                </Select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Message / Issue Details
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={8}
                  maxLength={800}
                  value={fbMessage}
                  onChange={(e) => setFbMessage(e.target.value)}
                  placeholder="Describe your issue or question clearly..."
                  className="w-full rounded-xl border border-[#dfd7cb] bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                loading={fbSubmitting}
                className="w-full sm:w-auto"
              >
                <Send className="w-4 h-4" />
                Submit to Administration
              </Button>
            </form>
          )}
        </Card>
      </div>

      {/* Forgot Reg ID Modal */}
      <Modal
        open={recoverOpen}
        onClose={() => setRecoverOpen(false)}
        title="Recover Your Registration ID"
      >
        <form onSubmit={handleRecoverSubmit} className="space-y-4">
          <p className="text-sm text-slate-600">
            Enter the exact full name and mobile number used during
            registration to look up your Registration ID.
          </p>
          <Input
            label="Exact Full Name"
            placeholder="e.g. Muhammad Ali"
            value={recoverFullName}
            onChange={(e) => setRecoverFullName(e.target.value)}
            required
          />
          <Input
            label="Registered Mobile Number"
            type="tel"
            inputMode="tel"
            placeholder="03001234567"
            value={recoverPhone}
            onChange={(e) => setRecoverPhone(e.target.value)}
            required
          />

          {recoverError && (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
            >
              {recoverError}
            </p>
          )}

          {recoveredId && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
              <div>
                <p className="text-xs font-semibold text-emerald-800 uppercase">
                  Found Registration ID
                </p>
                <p className="font-mono-code text-lg font-extrabold text-emerald-950">
                  {recoveredId}
                </p>
              </div>
              <Button
                type="button"
                variant="primary"
                size="md"
                className="w-full"
                onClick={async () => {
                  const targetPhone = recoverPhone;
                  setRegId(recoveredId);
                  setPhone(targetPhone);
                  setRecoverOpen(false);
                  await runStatusLookup(recoveredId, targetPhone);
                }}
              >
                Load Pass Status Now
              </Button>
            </div>
          )}

          <Button
            type="submit"
            variant="secondary"
            size="lg"
            className="w-full"
            loading={recoverLoading}
          >
            Find My Registration ID
          </Button>
        </form>
      </Modal>
    </main>
  );
}
