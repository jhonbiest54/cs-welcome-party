"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Turnstile } from "@marsidev/react-turnstile";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  HelpCircle,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import { Button, Card, Input, Modal, ToastProvider, useToast } from "@/components/ui";
import { compressImageClient } from "@/lib/client/compress-image";
import type { PublicStatusPayload } from "@/lib/status/lookup";
import { ApprovedPassPreview } from "./ApprovedPassPreview";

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

  // Missing photo upload state
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Resubmit state
  const [resubmitTrxId, setResubmitTrxId] = useState("");
  const [resubmitPayerName, setResubmitPayerName] = useState("");
  const [resubmitPayerRef, setResubmitPayerRef] = useState("");
  const [resubmitPhotoFile, setResubmitPhotoFile] = useState<File | null>(null);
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

  function syncResubmitDefaults(payload: PublicStatusPayload) {
    setResubmitTrxId(payload.trxId ?? "");
    setResubmitPayerName(payload.payerName ?? "");
    setResubmitPayerRef(payload.payerRef ?? "");
    setResubmitPhotoFile(null);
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

  async function handlePhotoUpload(e: FormEvent) {
    e.preventDefault();
    if (!result || !photoFile) return;

    setPhotoError(null);
    setPhotoUploading(true);
    try {
      const compressed = await compressImageClient(photoFile, {
        maxLongEdge: 720,
        quality: 0.72,
        centerFace: true,
      });

      const form = new FormData();
      form.append("regId", result.regId);
      form.append("phone", phone);
      form.append("turnstileToken", turnstileToken);
      form.append("file", compressed);

      const res = await fetch("/api/status/photo", {
        method: "POST",
        body: form,
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; registration?: PublicStatusPayload; error?: string }
        | null;

      if (!res.ok || !json?.ok || !json.registration) {
        setPhotoError(json?.error ?? "Unable to upload portrait photo.");
        return;
      }

      setResult(json.registration);
      setPhotoFile(null);
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
      setPhotoPreviewUrl(null);
      pushToast(
        "Portrait uploaded! Attached for final admin approval.",
        "success"
      );
    } catch {
      setPhotoError("Network error uploading photo. Please try again.");
    } finally {
      setPhotoUploading(false);
    }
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

      if (resubmitPhotoFile) {
        const compressedPhoto = await compressImageClient(resubmitPhotoFile, {
          maxLongEdge: 720,
          quality: 0.72,
          centerFace: true,
        });
        form.append("photo", compressedPhoto);
      }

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

  const statusMeta = result ? STATUS_META[result.status] : null;
  const StatusIcon = statusMeta?.icon ?? Clock;

  return (
    <main className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 pb-12">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 pt-5 sm:pt-8 space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#e7dfd4] bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-orange-300 hover:text-orange-700 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Home
          </Link>
          <Link
            href="/register"
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors"
          >
            Register New Pass
          </Link>
        </div>

        {/* Page Header + Lookup Card */}
        <Card className="p-5 sm:p-7 space-y-5">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 font-mono-code text-xs font-semibold text-orange-700">
              <Search className="h-3.5 w-3.5" />
              PASS STATUS &amp; DOWNLOAD
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
              Check Your Registration Status
            </h1>
            <p className="text-sm text-slate-600">
              Enter your Registration ID and registered mobile number to view
              approval status, upload a missing portrait photo, or download your
              event pass.
            </p>
          </div>

          <form onSubmit={handleLookupSubmit} className="space-y-4">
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
              <div className="pt-1">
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
                    <p className="text-xs text-slate-500">Portrait Photo</p>
                    <p className="font-semibold text-slate-900">
                      {result.hasPhoto ? "Uploaded" : "Missing"}
                    </p>
                  </div>
                </div>

                {/* Status-specific guidance */}
                {result.status === "pending" && result.hasPhoto && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900 space-y-1">
                    <p className="font-bold">Verification in Progress</p>
                    <p>
                      Your registration and portrait photo are in the admin
                      verification queue. Once approved, your QR entry pass will
                      appear here for download.
                    </p>
                  </div>
                )}

                {result.status === "approved" && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-900 space-y-1">
                    <p className="font-bold flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-emerald-700" />
                      Pass Approved for Gate Entry
                    </p>
                    <p>
                      {result.pass?.checkedIn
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

              {/* Missing Portrait Photo Card (especially for CR/GR Cash students) */}
              {!result.hasPhoto &&
                (result.status === "pending" ||
                  result.status === "resubmit") && (
                  <Card className="p-5 sm:p-6 border-2 border-orange-400/70 space-y-4">
                    <div className="flex items-start gap-3">
                      <div className="h-10 w-10 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
                        <Camera className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                          Upload Your Portrait Photo to Complete Approval
                        </h3>
                        <p className="text-sm text-slate-600 mt-0.5">
                          Cash registrations require a clear portrait photo before
                          your pass can be approved and generated.
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handlePhotoUpload} className="space-y-4">
                      <label className="block">
                        <span className="sr-only">Choose Portrait Photo</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            const f = e.target.files?.[0] ?? null;
                            setPhotoFile(f);
                            if (photoPreviewUrl)
                              URL.revokeObjectURL(photoPreviewUrl);
                            setPhotoPreviewUrl(
                              f ? URL.createObjectURL(f) : null
                            );
                          }}
                          className="block w-full text-sm text-slate-700 file:mr-4 file:min-h-[44px] file:rounded-xl file:border-0 file:bg-orange-100 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-orange-800 hover:file:bg-orange-200 cursor-pointer"
                          required
                        />
                      </label>

                      {photoPreviewUrl && (
                        <div className="flex items-center gap-3 rounded-xl border border-[#e7dfd4] bg-[#faf8f5] p-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={photoPreviewUrl}
                            alt="Selected portrait preview"
                            className="h-16 w-16 rounded-xl object-cover border border-orange-300"
                          />
                          <p className="text-xs text-slate-600">
                            Ready to upload ({photoFile?.name})
                          </p>
                        </div>
                      )}

                      {photoError && (
                        <p
                          role="alert"
                          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
                        >
                          {photoError}
                        </p>
                      )}

                      <Button
                        type="submit"
                        variant="primary"
                        size="lg"
                        className="w-full"
                        loading={photoUploading}
                        disabled={!photoFile}
                      >
                        <Upload className="h-4 w-4" />
                        Upload Portrait Photo
                      </Button>
                    </form>
                  </Card>
                )}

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

                    <div>
                      <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                        {result.hasPhoto
                          ? "Replace Portrait Photo (Optional)"
                          : "Portrait Photo (Required)"}
                      </label>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) =>
                          setResubmitPhotoFile(e.target.files?.[0] ?? null)
                        }
                        required={!result.hasPhoto}
                        className="block w-full text-sm text-slate-700 file:mr-4 file:min-h-[44px] file:rounded-xl file:border-0 file:bg-slate-100 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-slate-800 hover:file:bg-slate-200 cursor-pointer"
                      />
                    </div>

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
                    Registration Summary
                  </p>
                  <div className="flex items-center gap-4">
                    <div className="h-16 w-16 rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] overflow-hidden flex items-center justify-center shrink-0">
                      {result.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={result.photoUrl}
                          alt={result.fullName}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Camera className="h-6 w-6 text-slate-400" />
                      )}
                    </div>
                    <div>
                      <p className="font-bold text-slate-900">
                        {result.fullName}
                      </p>
                      <p className="font-mono-code text-xs text-slate-600">
                        {result.regId}
                      </p>
                    </div>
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
                        ? [result.event.venue, result.event.eventDate]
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
            registration. Rate-limited to 5 attempts every 15 minutes.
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
