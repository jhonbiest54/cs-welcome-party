"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, MessageCircle, Sparkles } from "lucide-react";
import { Button, Modal } from "@/components/ui";

const INTRO_POPUP_VERSION = "v1";

function getIntroStorageKey(staffUserId: string): string {
  return `awkum_ai_chatbot_intro_${INTRO_POPUP_VERSION}_${staffUserId}`;
}

export function CrAiIntroPopup({
  staffUserId,
  staffName,
  role,
  pausedByHigherModal = false,
}: {
  staffUserId: string;
  staffName: string;
  role: "cr" | "gr";
  pausedByHigherModal?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [hiWave, setHiWave] = useState(false);

  useEffect(() => {
    if (!open) return;
    let blinkTimeout: number | undefined;
    let unblinkTimeout: number | undefined;

    const scheduleBlink = () => {
      blinkTimeout = window.setTimeout(() => {
        setIsBlinking(true);
        unblinkTimeout = window.setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, 130);
      }, 2000 + Math.random() * 2400);
    };
    scheduleBlink();

    const waveId = window.setInterval(() => {
      setHiWave((prev) => !prev);
    }, 1800);

    return () => {
      if (blinkTimeout) window.clearTimeout(blinkTimeout);
      if (unblinkTimeout) window.clearTimeout(unblinkTimeout);
      window.clearInterval(waveId);
    };
  }, [open]);

  useEffect(() => {
    if (pausedByHigherModal || typeof window === "undefined") return;
    try {
      const seen = window.localStorage.getItem(getIntroStorageKey(staffUserId));
      if (!seen) {
        const timer = window.setTimeout(() => {
          setOpen(true);
        }, 450);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // Ignore storage errors
    }
  }, [staffUserId, pausedByHigherModal]);

  function dismiss(openAssistant = false) {
    try {
      window.localStorage.setItem(
        getIntroStorageKey(staffUserId),
        new Date().toISOString()
      );
    } catch {
      // Ignore storage errors
    }
    setOpen(false);
    if (openAssistant && typeof window !== "undefined") {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent("awkum:open-ai-copilot"));
      }, 150);
    }
  }

  const isGr = role === "gr";
  const assistantTitle = isGr ? "GR AI Assistant" : "CR AI Assistant";
  const firstName = staffName.trim().split(/\s+/)[0] || staffName.trim() || "there";

  return (
    <Modal
      open={open}
      onClose={() => dismiss(false)}
      title={`Meet Your New ${assistantTitle}`}
      size="md"
    >
      <div className="space-y-4">
        {/* Top 3D Bot Showcase with Blinking & "Hiiii!" Smile */}
        <div className="flex items-center gap-4 rounded-2xl border border-orange-200 bg-gradient-to-br from-[#fff7ed] via-white to-[#faf8f5] p-4">
          <div className="relative shrink-0 cb-float">
            {/* Animated "Hiiii!" Speech Bubble */}
            <span
              aria-hidden="true"
              className={`absolute -top-3.5 -right-5 z-10 rounded-full bg-white border border-orange-300 px-2 py-0.5 text-[10px] font-extrabold text-[#FF6B00] shadow-xs transition-transform duration-300 ${
                hiWave ? "-translate-y-0.5 scale-105" : "translate-y-0 scale-100"
              }`}
            >
              Hiiii! 👋
            </span>

            <div className="cb-bot-3d w-13 h-13 rounded-full flex flex-col items-center justify-center overflow-hidden">
              <span className="cb-eyes !gap-1.5 mt-0.5">
                {[0, 1].map((idx) => (
                  <span
                    key={idx}
                    className={`cb-eye w-3.5 h-3.5 rounded-full border border-[#1e1b18] flex items-center justify-center overflow-hidden transition-transform duration-150 ${
                      isBlinking ? "scale-y-[0.1]" : "scale-y-100"
                    }`}
                  >
                    <span
                      className={`cb-pupil w-1.5 h-1.5 rounded-full transition-transform duration-300 ${
                        hiWave ? "translate-x-[0.5px] -translate-y-[0.5px]" : ""
                      }`}
                    />
                  </span>
                ))}
              </span>
              {/* Happy Curved Little Smile */}
              <span
                aria-hidden="true"
                className="mt-1 w-3.5 h-1.5 rounded-b-full border-b-2 border-[#181410]"
              />
            </div>
          </div>

          <div className="min-w-0 space-y-0.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 border border-orange-200 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-orange-700">
              <Sparkles className="w-3 h-3" />
              New Portal Upgrade
            </span>
            <p className="text-sm font-extrabold text-slate-900">
              Hi {firstName}! Say hello to your {assistantTitle}
            </p>
          </div>
        </div>

        {/* Friendly Description */}
        <p className="text-sm text-slate-700 leading-relaxed">
          {isGr
            ? "We've upgraded the portal interface and added a friendly AI companion on your desk to make managing your class smooth, clear, and stress-free."
            : "We've upgraded the portal interface and added a friendly AI companion on your desk to help you manage your class quickly and effortlessly."}
        </p>

        <div className="rounded-2xl border border-[#e7dfd4] bg-[#faf8f5] p-3.5 space-y-2 text-xs sm:text-sm text-slate-700">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
            <span>
              <strong className="text-slate-900">Your Personal Desk Friend:</strong>{" "}
              Ask about unpaid students, class collections, or your balance anytime.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
            <span>
              <strong className="text-slate-900">Official Payment Numbers:</strong>{" "}
              Get active EasyPaisa &amp; Bank details plus step-by-step settlement help.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-orange-600 shrink-0 mt-0.5" />
            <span>
              <strong className="text-slate-900">Always Available:</strong>{" "}
              Tap the floating orange bot in the corner whenever you need help—you can drag it anywhere on screen.
            </span>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="w-full sm:w-auto sm:flex-1"
            onClick={() => dismiss(true)}
          >
            <MessageCircle className="w-4 h-4" />
            Try {assistantTitle}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="lg"
            className="w-full sm:w-auto sm:flex-1"
            onClick={() => dismiss(false)}
          >
            OK, Got It
          </Button>
        </div>
      </div>
    </Modal>
  );
}
