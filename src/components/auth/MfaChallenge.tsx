"use client";

import { useEffect, useState } from "react";
import {
  ShieldAlert,
  ShieldCheck,
  Copy,
  Check,
  Loader2,
  LogOut,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

interface VerifiedFactor {
  id: string;
  friendly_name?: string;
}

export function MfaChallenge({ userEmail }: { userEmail: string }) {
  const [initializing, setInitializing] = useState(true);
  const [mode, setMode] = useState<"verify" | "enroll">("verify");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadFactors() {
      const supabase = createSupabaseBrowserClient();
      const { data: factorsData, error: listErr } =
        await supabase.auth.mfa.listFactors();

      if (!active) return;

      if (listErr) {
        setError(listErr.message);
        setInitializing(false);
        return;
      }

      const verifiedTotp = (factorsData?.totp ?? []).find(
        (f: { status?: string }) => f.status === "verified"
      ) as VerifiedFactor | undefined;

      if (verifiedTotp) {
        setMode("verify");
        setFactorId(verifiedTotp.id);
        setInitializing(false);
        return;
      }

      const unverified = (factorsData?.all ?? []).filter(
        (f: { factor_type?: string; status?: string }) =>
          f.factor_type === "totp" && f.status === "unverified"
      );
      for (const f of unverified) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }

      const { data: enrollData, error: enrollErr } =
        await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: "AWKUM CS Admin TOTP",
        });

      if (!active) return;

      if (enrollErr || !enrollData) {
        setError(enrollErr?.message ?? "Unable to initialize 2FA enrollment.");
        setInitializing(false);
        return;
      }

      setMode("enroll");
      setFactorId(enrollData.id);
      setQrSvg(enrollData.totp.qr_code);
      setSecret(enrollData.totp.secret);
      setInitializing(false);
    }

    loadFactors();
    return () => {
      active = false;
    };
  }, []);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    const cleanCode = code.replace(/\D/g, "");
    if (cleanCode.length !== 6) {
      setError("Enter the 6-digit code from your Authenticator app.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: cleanCode,
      });
      if (verifyErr) {
        setError("Invalid or expired 2FA code. Please try the current code.");
        return;
      }
      window.location.assign("/admin");
    } catch {
      setError("Verification failed. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopySecret() {
    if (!secret) return;
    await navigator.clipboard.writeText(secret);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <main className="min-h-[100dvh] bg-[#faf8f5] bg-pass-grid text-slate-900 flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-3xl border border-[#e7dfd4] bg-white p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-orange-50 border border-orange-200 flex items-center justify-center text-orange-600 shrink-0">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <span className="font-mono-code text-[11px] uppercase tracking-widest text-orange-600 font-semibold">
                AAL2 Enforcement
              </span>
              <h1 className="text-xl font-bold text-slate-900">
                {mode === "enroll"
                  ? "Enroll Authenticator 2FA"
                  : "Verify Authenticator Code"}
              </h1>
            </div>
          </div>

          <form action="/api/auth/logout" method="POST">
            <button
              type="submit"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-[#dfd7cb] hover:border-slate-400 px-3 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Exit
            </button>
          </form>
        </div>

        <p className="text-xs text-slate-600">
          Signed in as{" "}
          <span className="font-mono-code text-slate-900 font-semibold">
            {userEmail}
          </span>
          . Admin access requires Time-based One-Time Password (TOTP)
          verification.
        </p>

        {initializing ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500 text-sm">
            <Loader2 className="h-6 w-6 animate-spin text-orange-600" />
            <span>Preparing TOTP security challenge...</span>
          </div>
        ) : (
          <>
            {mode === "enroll" && qrSvg && (
              <div className="space-y-4 rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] p-4">
                <p className="text-xs text-slate-600 leading-relaxed">
                  Scan this QR code with Google Authenticator, Authy, or
                  1Password, then enter the 6-digit code below.
                </p>
                <div className="mx-auto w-44 h-44 rounded-2xl border border-[#e7dfd4] bg-white p-2.5 flex items-center justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrSvg}
                    alt="TOTP 2FA QR Code"
                    className="w-full h-full object-contain"
                  />
                </div>
                {secret && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#dfd7cb] bg-white px-3 py-2">
                    <code className="font-mono-code text-xs text-orange-700 truncate">
                      {secret}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopySecret}
                      className="min-h-[36px] min-w-[36px] rounded-lg px-2 text-xs text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
              >
                <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleVerify} className="space-y-4">
              <div>
                <label
                  htmlFor="totp-code"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-2"
                >
                  6-Digit Authenticator Code
                </label>
                <input
                  id="totp-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="000000"
                  className="w-full min-h-[52px] rounded-xl border border-[#dfd7cb] bg-white px-4 text-center font-mono-code text-xl tracking-[0.45em] text-slate-900 placeholder:text-slate-300 focus:border-orange-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || code.length < 6}
                className="w-full min-h-[48px] rounded-xl bg-orange-600 hover:bg-orange-500 disabled:opacity-50 px-5 py-3 text-base font-semibold text-white transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Verifying...
                  </>
                ) : (
                  "Unlock Admin Console"
                )}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
