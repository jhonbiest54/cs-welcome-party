"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CsLogoFrame } from "@/components/brand/CsLogo";
import { Turnstile } from "@marsidev/react-turnstile";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  FileImage,
  Loader2,
  ShieldCheck,
  Smartphone,
  Building2,
  AlertCircle,
  User,
} from "lucide-react";
import { MotionProvider } from "@/components/motion/MotionProvider";
import {
  BlobSelect,
  BlurReveal,
  copyToClipboard,
} from "@/components/ui/motion-kit";
import {
  Button,
  Input,
  Select,
  Stepper,
  ToastProvider,
  useToast,
  type StepItem,
} from "@/components/ui";
import { compressImageClient } from "@/lib/client/compress-image";
import {
  getSectionsForSemester,
  PROGRAM_OPTIONS,
  SEMESTER_OPTIONS,
  stripTrxHash,
} from "@/lib/validation/registration";
import { normalizePakPhone } from "@/lib/validation/upload";

export interface PaymentAccountOption {
  id: string;
  method: "easypaisa" | "jazzcash" | "bank";
  label: string;
  account_title: string;
  account_number: string;
  bank_name: string | null;
  iban: string | null;
  instructions: string | null;
}

export interface InitialPaymentConfig {
  eventTitle: string;
  feeAmount: number;
  registrationOpen: boolean;
  accounts: PaymentAccountOption[];
  onlinePaymentNotice?: {
    enabled: boolean;
    preferJazzcash: boolean;
    title: string;
    message: string;
  };
}

const STEPS: StepItem[] = [
  { id: "details", label: "Details" },
  { id: "photo", label: "Photo" },
  { id: "payment", label: "Payment" },
  { id: "review", label: "Review" },
];

const DRAFT_STORAGE_KEY = "awkum_cs_reg_draft_v1";

interface DraftState {
  fullName: string;
  phone: string;
  email: string;
  program: "bscs" | "bsai" | "bsse" | "bscys";
  semester: number;
  section: "A" | "B" | "C";
  payMethod: "easypaisa" | "jazzcash" | "bank";
  trxId: string;
  payerName: string;
  payerRef: string;
}

const DEFAULT_DRAFT: DraftState = {
  fullName: "",
  phone: "",
  email: "",
  program: "bscs",
  semester: 1,
  section: "A",
  payMethod: "easypaisa",
  trxId: "",
  payerName: "",
  payerRef: "",
};

function WizardInner({
  initialConfig,
  turnstileSiteKey,
}: {
  initialConfig: InitialPaymentConfig;
  turnstileSiteKey: string;
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<DraftState>(DEFAULT_DRAFT);
  const [hydratedDraft, setHydratedDraft] = useState(false);

  const [feeAmount, setFeeAmount] = useState(initialConfig.feeAmount);
  const [registrationOpen, setRegistrationOpen] = useState(
    initialConfig.registrationOpen
  );
  const [accounts, setAccounts] = useState<PaymentAccountOption[]>(
    initialConfig.accounts
  );
  const [selectedAccountId, setSelectedAccountId] = useState<string>(
    initialConfig.accounts.find((a) => a.method === "easypaisa")?.id ??
      initialConfig.accounts[0]?.id ??
      ""
  );

  // Uploaded private bucket references
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  const [agreedTerms, setAgreedTerms] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Restore text draft from localStorage
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<DraftState>;
        setDraft((prev) => ({
          ...prev,
          ...parsed,
          semester: [1, 3, 5, 7].includes(Number(parsed.semester))
            ? Number(parsed.semester)
            : prev.semester,
        }));
      }
    } catch {
      // Ignore corrupt localStorage
    } finally {
      setHydratedDraft(true);
    }
  }, []);

  // Persist text draft to localStorage
  useEffect(() => {
    if (!hydratedDraft) return;
    try {
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }
  }, [draft, hydratedDraft]);

  // Refresh live payment config from GET /api/payment-info
  useEffect(() => {
    let active = true;
    fetch("/api/payment-info", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          info: {
            feeAmount?: number;
            registrationOpen?: boolean;
            accounts?: PaymentAccountOption[];
          } | null
        ) => {
          if (!active || !info) return;
          if (typeof info.feeAmount === "number") setFeeAmount(info.feeAmount);
          if (typeof info.registrationOpen === "boolean") {
            setRegistrationOpen(info.registrationOpen);
          }
          if (Array.isArray(info.accounts) && info.accounts.length > 0) {
            setAccounts(info.accounts);
          }
        }
      )
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const availableOnlineMethods = useMemo(
    () =>
      (
        [
          { value: "jazzcash", label: "JazzCash" },
          { value: "easypaisa", label: "Easypaisa" },
          { value: "bank", label: "Bank Transfer" },
        ] as const
      ).filter((opt) =>
        accounts.some(
          (a) => a.method === opt.value && a.account_number.trim().length > 0
        )
      ),
    [accounts]
  );

  useEffect(() => {
    if (
      availableOnlineMethods.length > 0 &&
      !availableOnlineMethods.some((m) => m.value === draft.payMethod)
    ) {
      setDraft((prev) => ({
        ...prev,
        payMethod: availableOnlineMethods[0].value,
      }));
    }
  }, [availableOnlineMethods, draft.payMethod]);

  const methodAccounts = useMemo(
    () => accounts.filter((a) => a.method === draft.payMethod),
    [accounts, draft.payMethod]
  );

  // Ensure selectedAccountId stays synced with active method
  useEffect(() => {
    if (
      methodAccounts.length > 0 &&
      !methodAccounts.some((a) => a.id === selectedAccountId)
    ) {
      setSelectedAccountId(methodAccounts[0].id);
    }
  }, [methodAccounts, selectedAccountId]);

  const activeAccount =
    methodAccounts.find((a) => a.id === selectedAccountId) ??
    methodAccounts[0] ??
    null;

  const availableSections = getSectionsForSemester(draft.semester);

  function updateDraft<K extends keyof DraftState>(key: K, val: DraftState[K]) {
    setError(null);
    setDraft((prev) => ({ ...prev, [key]: val }));
  }

  function handleSemesterChange(newSem: number) {
    setError(null);
    const secs = getSectionsForSemester(newSem);
    setDraft((prev) => ({
      ...prev,
      semester: newSem,
      section: secs.includes(prev.section) ? prev.section : "A",
    }));
  }

  async function handleCopy(text: string, key: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      pushToast("Copied to clipboard", "success");
      setTimeout(() => setCopiedKey(null), 1800);
    }
  }

  async function handleFileUpload(
    purpose: "photo" | "receipt",
    rawFile: File | undefined
  ) {
    if (!rawFile) return;
    setError(null);

    const setBusy =
      purpose === "photo" ? setUploadingPhoto : setUploadingReceipt;
    setBusy(true);

    try {
      const compressed = await compressImageClient(rawFile, {
        maxLongEdge: purpose === "photo" ? 720 : 1080,
        quality: 0.72,
        centerFace: purpose === "photo",
      });

      const fd = new FormData();
      fd.set("purpose", purpose);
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
        const msg = json.error ?? "Upload failed. Try a JPG, PNG, or WebP image.";
        setError(msg);
        pushToast(msg, "error");
        return;
      }

      const localUrl = URL.createObjectURL(compressed);
      if (purpose === "photo") {
        setPhotoPath(json.path);
        setPhotoPreview(localUrl);
        pushToast("Portrait photo uploaded securely", "success");
      } else {
        setReceiptPath(json.path);
        setReceiptPreview(localUrl);
        pushToast("Payment receipt uploaded securely", "success");
      }
    } catch {
      setError("Network error while uploading image.");
    } finally {
      setBusy(false);
    }
  }

  function validateStep(index: number): string | null {
    if (index === 0) {
      if (draft.fullName.trim().length < 3) {
        return "Enter your full name (at least 3 characters).";
      }
      if (!normalizePakPhone(draft.phone)) {
        return "Enter a valid Pakistani mobile number (e.g. 03001234567).";
      }
      if (
        draft.email.trim() &&
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())
      ) {
        return "Enter a valid email address or leave it blank.";
      }
      return null;
    }

    if (index === 1) {
      if (!photoPath) {
        return "Please upload your portrait photo before continuing.";
      }
      return null;
    }

    if (index === 2) {
      if (!activeAccount) {
        return "No active payment account available for this method.";
      }
      const cleanTrx = stripTrxHash(draft.trxId);
      if (draft.payMethod === "easypaisa" && !/^\d{11}$/.test(cleanTrx)) {
        return "Easypaisa TRX ID must be exactly 11 digits (e.g. 12345678901).";
      }
      if (
        draft.payMethod === "jazzcash" &&
        !/^[A-Za-z0-9\-_/]{8,30}$/.test(cleanTrx)
      ) {
        return "JazzCash Transaction ID (TID) must be 8–30 characters.";
      }
      if (
        draft.payMethod === "bank" &&
        !/^[A-Za-z0-9\-_/]{6,30}$/.test(cleanTrx)
      ) {
        return "Bank reference ID must be 6–30 alphanumeric characters.";
      }
      if (draft.payerName.trim().length < 2) {
        return "Enter the sender account name.";
      }
      if (!/^\d{4}$/.test(draft.payerRef.trim())) {
        return "Enter the last 4 digits of the sender account/number.";
      }
      if (!receiptPath) {
        return "Please upload your payment receipt screenshot.";
      }
      return null;
    }

    return null;
  }

  function handleNext() {
    const err = validateStep(step);
    if (err) {
      setError(err);
      pushToast(err, "error");
      return;
    }
    setError(null);
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleBack() {
    setError(null);
    setStep((s) => Math.max(0, s - 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleSubmit() {
    setError(null);
    for (let i = 0; i <= 2; i++) {
      const err = validateStep(i);
      if (err) {
        setStep(i);
        setError(err);
        return;
      }
    }
    if (!agreedTerms) {
      setError("Please confirm the checkbox before submitting.");
      return;
    }
    if (turnstileSiteKey && !turnstileToken) {
      setError("Please complete the human verification check.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: draft.fullName,
          phone: draft.phone,
          email: draft.email,
          program: draft.program,
          semester: draft.semester,
          section: draft.section,
          photoPath,
          payMethod: draft.payMethod,
          paidToAccountId: activeAccount?.id,
          trxId: stripTrxHash(draft.trxId),
          payerName: draft.payerName,
          payerRef: draft.payerRef.trim(),
          receiptPath,
          expectedFee: feeAmount,
          agreedTerms: true,
          turnstileToken,
        }),
      });

      const json = (await res.json()) as {
        ok?: boolean;
        regId?: string;
        fullName?: string;
        program?: string;
        semester?: number;
        section?: string;
        amount?: number;
        payMethod?: string;
        createdAt?: string;
        currentFee?: number;
        error?: string;
      };

      if (res.status === 409 && typeof json.currentFee === "number") {
        setFeeAmount(json.currentFee);
        setError(
          json.error ??
            `Event fee changed to ${json.currentFee} PKR. Please review and submit again.`
        );
        pushToast(`Fee updated to ${json.currentFee} PKR`, "info");
        return;
      }

      if (!res.ok || !json.ok || !json.regId) {
        const msg = json.error ?? "Registration failed. Please check your details.";
        setError(msg);
        pushToast(msg, "error");
        return;
      }

      try {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
        window.sessionStorage.setItem(
          "awkum_cs_last_reg",
          JSON.stringify({
            regId: json.regId,
            fullName: json.fullName,
            program: json.program,
            semester: json.semester,
            section: json.section,
            amount: json.amount,
            payMethod: json.payMethod,
            createdAt: json.createdAt,
          })
        );
      } catch {
        // Ignore storage restrictions
      }

      router.push(`/register/success?regId=${encodeURIComponent(json.regId)}`);
    } catch {
      setError("Network error while submitting registration.");
    } finally {
      setSubmitting(false);
    }
  }

  const programLabel =
    PROGRAM_OPTIONS.find((p) => p.value === draft.program)?.label ??
    draft.program.toUpperCase();

  return (
    <div className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 pb-28 sm:pb-12">
      {/* Compact Header */}
      <header className="sticky top-0 z-30 border-b border-[#e8e0d4] bg-[#faf8f5]/90 backdrop-blur-xl">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <CsLogoFrame size="sm" alt="AWKUM CS Crest" priority />
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 truncate sm:hidden">
                AWKUM CS Party 2026
              </p>
              <p className="text-sm font-bold text-slate-900 truncate hidden sm:block">
                {initialConfig.eventTitle}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                Online Registration · {feeAmount} PKR
              </p>
            </div>
          </Link>

          <Link
            href="/"
            className="min-h-[44px] shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-xl border border-[#dfd7cb] bg-white hover:border-orange-400 px-3.5 text-xs sm:text-sm font-semibold text-slate-700"
          >
            <ArrowLeft className="h-4 w-4" />
            Home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-10">
        {!registrationOpen && (
          <div className="mb-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 flex items-start gap-2.5">
            <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Online registration is currently paused or full. Check{" "}
              <Link href="/status" className="font-semibold underline">
                /status
              </Link>{" "}
              if you already registered.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left 4-Step Wizard */}
          <BlurReveal className="lg:col-span-7 md:max-w-[640px] md:mx-auto lg:max-w-none w-full">
            <div className="rounded-3xl border border-[#e7dfd4] bg-white p-5 sm:p-8 shadow-xl space-y-6">
              <Stepper steps={STEPS} currentIndex={step} />

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800"
                >
                  <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* STEP 1: DETAILS */}
              {step === 0 && (
                <div className="space-y-4">
                  <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                      Student Details
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">
                      No roll number required. Your draft saves automatically on
                      this device.
                    </p>
                  </div>

                  <Input
                    label="Full Name"
                    name="fullName"
                    required
                    value={draft.fullName}
                    onChange={(e) => updateDraft("fullName", e.target.value)}
                    placeholder="e.g. Muhammad Usman Khan"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      label="Mobile / WhatsApp Number"
                      name="phone"
                      type="tel"
                      required
                      value={draft.phone}
                      onChange={(e) => updateDraft("phone", e.target.value)}
                      placeholder="03XXXXXXXXX"
                      hint="Required to check pass status later"
                    />

                    <Input
                      label="Email (Optional)"
                      name="email"
                      type="email"
                      value={draft.email}
                      onChange={(e) => updateDraft("email", e.target.value)}
                      placeholder="you@gmail.com"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <Select
                      label="Program"
                      name="program"
                      value={draft.program}
                      onChange={(e) =>
                        updateDraft(
                          "program",
                          e.target.value as DraftState["program"]
                        )
                      }
                    >
                      {PROGRAM_OPTIONS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </Select>

                    <Select
                      label="Semester"
                      name="semester"
                      value={draft.semester}
                      onChange={(e) =>
                        handleSemesterChange(Number(e.target.value))
                      }
                    >
                      {SEMESTER_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          Semester {s}
                        </option>
                      ))}
                    </Select>

                    <Select
                      label="Section"
                      name="section"
                      value={draft.section}
                      onChange={(e) =>
                        updateDraft(
                          "section",
                          e.target.value as DraftState["section"]
                        )
                      }
                    >
                      {availableSections.map((sec) => (
                        <option key={sec} value={sec}>
                          Section {sec}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              )}

              {/* STEP 2: PORTRAIT PHOTO */}
              {step === 1 && (
                <div className="space-y-5">
                  <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                      Upload Your Portrait Photo
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">
                      Printed on your cryptographic QR entry pass for gate
                      verification. Automatically compressed for fast upload.
                    </p>
                  </div>

                  <div className="rounded-3xl border-2 border-dashed border-[#dfd7cb] bg-[#faf8f5] p-6 sm:p-8 flex flex-col items-center text-center gap-4">
                    <div className="h-32 w-32 rounded-full border-4 border-orange-400 bg-white overflow-hidden flex items-center justify-center shadow-md">
                      {photoPreview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={photoPreview}
                          alt="Student portrait preview"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Camera className="h-10 w-10 text-slate-400" />
                      )}
                    </div>

                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-900">
                        {photoPath
                          ? "Portrait Ready"
                          : "Choose a clear front-facing photo"}
                      </p>
                      <p className="text-xs text-slate-500">
                        JPG, PNG, or WebP · Max 3 MB · Stored in private encrypted
                        storage
                      </p>
                    </div>

                    <label className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 hover:bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm cursor-pointer transition-colors">
                      {uploadingPhoto ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Compressing &amp; Uploading...
                        </>
                      ) : photoPath ? (
                        <>
                          <CheckCircle2 className="h-4 w-4" />
                          Replace Portrait Photo
                        </>
                      ) : (
                        <>
                          <Camera className="h-4 w-4" />
                          Select Portrait Photo
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={uploadingPhoto}
                        onChange={(e) =>
                          handleFileUpload("photo", e.target.files?.[0])
                        }
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* STEP 3: SIMPLE ONLINE PAYMENT */}
              {step === 2 && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                        Send Fee &amp; Upload Receipt
                      </h1>
                      <p className="text-xs sm:text-sm text-slate-500 mt-1">
                        Send exactly{" "}
                        <strong className="text-orange-700">
                          {feeAmount} PKR
                        </strong>{" "}
                        and paste your transaction ID below.
                      </p>
                    </div>
                  </div>

                  {availableOnlineMethods.length > 0 ? (
                    <BlobSelect
                      fullWidth
                      layoutId="reg-pay-method"
                      value={draft.payMethod}
                      onChange={(m) => updateDraft("payMethod", m)}
                      options={[...availableOnlineMethods]}
                    />
                  ) : (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
                      No active online payment number is registered right now.
                    </div>
                  )}

                  {methodAccounts.length > 1 && (
                    <Select
                      label="Select Receiving Account"
                      value={selectedAccountId}
                      onChange={(e) => setSelectedAccountId(e.target.value)}
                    >
                      {methodAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.label} — {acc.account_title}
                        </option>
                      ))}
                    </Select>
                  )}

                  {activeAccount ? (
                    <div className="rounded-2xl border border-orange-200 bg-orange-50/70 p-4 sm:p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {activeAccount.method === "easypaisa" || activeAccount.method === "jazzcash" ? (
                            <Smartphone className="h-4 w-4 text-orange-600" />
                          ) : (
                            <Building2 className="h-4 w-4 text-orange-600" />
                          )}
                          <span className="text-sm font-bold text-slate-900">
                            {activeAccount.label}
                          </span>
                        </div>
                        <span className="font-mono-code text-xs font-bold text-orange-700 rounded-full bg-white border border-orange-200 px-2.5 py-0.5">
                          {feeAmount} PKR
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <span className="text-slate-500 uppercase tracking-wider">
                            Account Title
                          </span>
                          <p className="text-sm font-bold text-slate-900 mt-0.5">
                            {activeAccount.account_title}
                          </p>
                        </div>

                        <div>
                          <span className="text-slate-500 uppercase tracking-wider">
                            Account Number
                          </span>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="font-mono-code text-sm font-bold text-slate-900">
                              {activeAccount.account_number}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopy(activeAccount.account_number, "acc")
                              }
                              className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-white px-2.5 text-xs font-semibold text-orange-700 hover:bg-orange-100 cursor-pointer"
                            >
                              {copiedKey === "acc" ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              {copiedKey === "acc" ? "Copied" : "Copy"}
                            </button>
                          </div>
                        </div>
                      </div>

                      {activeAccount.iban && (
                        <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                          <span className="font-mono-code text-slate-700 truncate">
                            IBAN: {activeAccount.iban}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(activeAccount.iban!, "iban")
                            }
                            className="text-orange-700 font-semibold hover:underline shrink-0 cursor-pointer"
                          >
                            Copy IBAN
                          </button>
                        </div>
                      )}

                      {activeAccount.instructions && (
                        <p className="text-xs text-slate-600 pt-1 border-t border-orange-200/70">
                          {activeAccount.instructions}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
                      No active account found for {draft.payMethod}. Please
                      switch payment method.
                    </div>
                  )}

                  <Input
                    label={
                      draft.payMethod === "jazzcash"
                        ? "JazzCash Transaction ID (TID)"
                        : draft.payMethod === "easypaisa"
                          ? "Easypaisa 11-Digit TRX ID"
                          : "Bank Reference / TID"
                    }
                    name="trxId"
                    required
                    value={draft.trxId}
                    onChange={(e) =>
                      updateDraft("trxId", stripTrxHash(e.target.value))
                    }
                    placeholder={
                      draft.payMethod === "jazzcash"
                        ? "e.g. 012345678901"
                        : draft.payMethod === "easypaisa"
                          ? "e.g. 29184756102"
                          : "e.g. FT261194821"
                    }
                    hint={
                      draft.payMethod === "jazzcash"
                        ? "Enter your JazzCash TID — leading # is stripped automatically"
                        : draft.payMethod === "easypaisa"
                          ? "11 digits only — leading # is stripped automatically"
                          : "6 to 30 characters from your bank receipt"
                    }
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      label="Sender Account Name"
                      name="payerName"
                      required
                      value={draft.payerName}
                      onChange={(e) => updateDraft("payerName", e.target.value)}
                      placeholder="Name on sender account"
                    />

                    <Input
                      label="Sender Last 4 Digits"
                      name="payerRef"
                      inputMode="numeric"
                      maxLength={4}
                      required
                      value={draft.payerRef}
                      onChange={(e) =>
                        updateDraft(
                          "payerRef",
                          e.target.value.replace(/\D/g, "").slice(0, 4)
                        )
                      }
                      placeholder="e.g. 5586"
                    />
                  </div>

                  {/* Receipt Screenshot Upload */}
                  <div className="rounded-2xl border border-dashed border-[#d9cfc1] bg-[#faf8f5] p-4 flex flex-col sm:flex-row items-center gap-4">
                    <div className="h-16 w-16 rounded-xl border border-[#dfd7cb] bg-white overflow-hidden flex items-center justify-center shrink-0">
                      {receiptPreview ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={receiptPreview}
                          alt="Receipt preview"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <FileImage className="h-6 w-6 text-slate-400" />
                      )}
                    </div>

                    <div className="flex-1 text-center sm:text-left">
                      <p className="text-sm font-semibold text-slate-900">
                        {receiptPath
                          ? "Receipt Uploaded"
                          : "Payment Receipt Screenshot"}
                      </p>
                      <p className="text-xs text-slate-500">
                        Clear screenshot showing TRX ID &amp; {feeAmount} PKR
                        (JPG/PNG/WebP · Max 5 MB)
                      </p>
                    </div>

                    <label className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-orange-300 bg-orange-50 hover:bg-orange-100 px-4 py-2 text-sm font-semibold text-orange-700 cursor-pointer shrink-0">
                      {uploadingReceipt ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Uploading...
                        </>
                      ) : receiptPath ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          Replace
                        </>
                      ) : (
                        <>
                          <FileImage className="h-4 w-4" />
                          Upload Receipt
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={uploadingReceipt}
                        onChange={(e) =>
                          handleFileUpload("receipt", e.target.files?.[0])
                        }
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* STEP 4: REVIEW & SUBMIT */}
              {step === 3 && (
                <div className="space-y-5">
                  <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                      Review &amp; Submit
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">
                      Confirm everything looks right. You will receive your
                      unique Registration ID immediately.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] p-4 sm:p-5 space-y-4">
                    <div className="flex items-center gap-4">
                      <div className="h-16 w-16 rounded-full border-2 border-orange-400 bg-white overflow-hidden shrink-0">
                        {photoPreview ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={photoPreview}
                            alt="Your portrait"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <User className="h-full w-full p-4 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-base font-bold text-slate-900 truncate">
                          {draft.fullName}
                        </p>
                        <p className="font-mono-code text-xs text-orange-700 font-semibold">
                          {programLabel} · Sem {draft.semester} · Sec{" "}
                          {draft.section}
                        </p>
                        <p className="font-mono-code text-xs text-slate-600">
                          {draft.phone}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#e7dfd4] text-xs">
                      <div>
                        <span className="text-slate-500 uppercase tracking-wider">
                          Payment Method
                        </span>
                        <p className="text-sm font-semibold text-slate-900 mt-0.5">
                          {activeAccount?.label ?? draft.payMethod} ({feeAmount}{" "}
                          PKR)
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500 uppercase tracking-wider">
                          TRX / Reference ID
                        </span>
                        <p className="font-mono-code text-sm font-bold text-slate-900 mt-0.5">
                          {stripTrxHash(draft.trxId)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500 uppercase tracking-wider">
                          Sender Details
                        </span>
                        <p className="text-sm text-slate-800 mt-0.5">
                          {draft.payerName} (•••• {draft.payerRef})
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500 uppercase tracking-wider">
                          Attachments
                        </span>
                        <p className="text-sm text-emerald-700 font-semibold mt-0.5">
                          Portrait &amp; Receipt Verified ✓
                        </p>
                      </div>
                    </div>
                  </div>

                  {turnstileSiteKey && (
                    <div className="flex justify-center sm:justify-start">
                      <Turnstile
                        siteKey={turnstileSiteKey}
                        onSuccess={(token) => setTurnstileToken(token)}
                        onExpire={() => setTurnstileToken("")}
                      />
                    </div>
                  )}

                  <label className="flex items-start gap-3 rounded-2xl border border-[#e7dfd4] bg-white p-4 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agreedTerms}
                      onChange={(e) => setAgreedTerms(e.target.checked)}
                      className="mt-0.5 h-5 w-5 rounded border-slate-300 text-orange-600 focus:ring-orange-500 shrink-0"
                    />
                    <span className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                      I confirm my details and payment receipt are genuine, and
                      I understand the entry pass is single-entry only.
                    </span>
                  </label>
                </div>
              )}

              {/* Desktop / Tablet inline step controls */}
              <div className="hidden sm:flex items-center justify-between gap-3 pt-4 border-t border-[#efe9e0]">
                {step > 0 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleBack}
                    disabled={submitting}
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back
                  </Button>
                ) : (
                  <div />
                )}

                {step < STEPS.length - 1 ? (
                  <Button
                    type="button"
                    onClick={handleNext}
                    disabled={uploadingPhoto || uploadingReceipt}
                  >
                    Next Step
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={handleSubmit}
                    loading={submitting}
                    disabled={!registrationOpen}
                  >
                    Submit Registration
                    <CheckCircle2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </BlurReveal>

          {/* Right Desktop Sticky Live Summary Sidebar */}
          <aside className="hidden lg:block lg:col-span-5 sticky top-24">
            <div className="rounded-3xl border border-[#e7dfd4] bg-white p-6 shadow-lg space-y-5">
              <div className="flex items-center justify-between border-b border-[#efe9e0] pb-4">
                <div>
                  <span className="font-mono-code text-[11px] uppercase tracking-wider text-orange-600 font-semibold">
                    Live Summary
                  </span>
                  <h2 className="text-lg font-bold text-slate-900">
                    Your Registration
                  </h2>
                </div>
                <span className="rounded-full bg-orange-50 border border-orange-200 px-3 py-1 font-mono-code text-xs font-bold text-orange-700">
                  {feeAmount} PKR
                </span>
              </div>

              <div className="space-y-3 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Student</span>
                  <span className="font-semibold text-slate-900 text-right truncate max-w-[220px]">
                    {draft.fullName || "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Class</span>
                  <span className="font-mono-code text-xs font-semibold text-slate-800 uppercase">
                    {draft.program} · Sem {draft.semester}-{draft.section}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Mobile</span>
                  <span className="font-mono-code text-xs text-slate-800">
                    {draft.phone || "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Portrait</span>
                  <span
                    className={`text-xs font-semibold ${
                      photoPath ? "text-emerald-600" : "text-slate-400"
                    }`}
                  >
                    {photoPath ? "Uploaded ✓" : "Pending"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Payment</span>
                  <span className="text-xs font-semibold text-slate-800">
                    {activeAccount?.label ?? draft.payMethod}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Receipt</span>
                  <span
                    className={`text-xs font-semibold ${
                      receiptPath ? "text-emerald-600" : "text-slate-400"
                    }`}
                  >
                    {receiptPath ? "Uploaded ✓" : "Pending"}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] p-3.5 text-xs text-slate-600 flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-orange-600 shrink-0 mt-0.5" />
                <span>
                  Photos and payment screenshots are stored privately and served
                  only to verifying organizers.
                </span>
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Sticky Bottom Thumb Bar */}
      <div className="sm:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[#e8e0d4] bg-white/95 backdrop-blur-xl px-4 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] flex items-center gap-2.5 shadow-lg">
        {step > 0 && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleBack}
            disabled={submitting}
            className="px-4"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
        )}

        {step < STEPS.length - 1 ? (
          <Button
            type="button"
            size="sm"
            onClick={handleNext}
            disabled={uploadingPhoto || uploadingReceipt}
            className="flex-1"
          >
            Next ({step + 1}/{STEPS.length})
            <ArrowRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            onClick={handleSubmit}
            loading={submitting}
            disabled={!registrationOpen}
            className="flex-1"
          >
            Submit ({feeAmount} PKR)
            <CheckCircle2 className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

export function RegistrationWizard({
  initialConfig,
  turnstileSiteKey,
}: {
  initialConfig: InitialPaymentConfig;
  turnstileSiteKey: string;
}) {
  return (
    <MotionProvider>
      <ToastProvider>
        <WizardInner
          initialConfig={initialConfig}
          turnstileSiteKey={turnstileSiteKey}
        />
      </ToastProvider>
    </MotionProvider>
  );
}
