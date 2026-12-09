"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

let activeModalLocks = 0;
let savedBodyOverflow = "";
let savedHtmlOverflow = "";

function acquireModalScrollLock() {
  if (typeof document === "undefined") return;
  if (activeModalLocks === 0) {
    const b = document.body.style.overflow;
    const h = document.documentElement.style.overflow;
    savedBodyOverflow = b === "hidden" ? "" : b;
    savedHtmlOverflow = h === "hidden" ? "" : h;
  }
  activeModalLocks += 1;
  document.body.style.overflow = "hidden";
  document.documentElement.style.overflow = "hidden";
}

function releaseModalScrollLock() {
  if (typeof document === "undefined") return;
  activeModalLocks = Math.max(0, activeModalLocks - 1);
  if (activeModalLocks === 0) {
    document.body.style.overflow = savedBodyOverflow;
    document.documentElement.style.overflow = savedHtmlOverflow;
  }
}

export function clearStuckModalScrollLock() {
  if (typeof document === "undefined") return;
  if (!document.querySelector('[role="dialog"][aria-modal="true"]')) {
    activeModalLocks = 0;
    if (document.body.style.overflow === "hidden") {
      document.body.style.overflow = savedBodyOverflow || "";
    }
    if (document.documentElement.style.overflow === "hidden") {
      document.documentElement.style.overflow = savedHtmlOverflow || "";
    }
  }
}

export function Modal({
  open,
  onClose,
  title,
  size = "md",
  fullScreenMobile = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  size?: "md" | "xl";
  fullScreenMobile?: boolean;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    acquireModalScrollLock();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      releaseModalScrollLock();
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!open || !mounted) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-sm p-0 sm:p-4 overscroll-contain"
    >
      <div
        className="absolute inset-0 touch-none"
        aria-hidden="true"
        onClick={() => onCloseRef.current()}
      />
      <div
        className={`relative z-10 w-full animate-[gpu-fade-slide-up_180ms_cubic-bezier(0.22,1,0.36,1)] ${
          size === "xl" ? "sm:max-w-4xl" : "sm:max-w-lg"
        } ${
          fullScreenMobile
            ? "h-[100dvh] sm:h-auto sm:max-h-[90dvh] rounded-none sm:rounded-3xl pt-[calc(1rem+env(safe-area-inset-top))] sm:pt-6"
            : "max-h-[92dvh] rounded-t-3xl sm:rounded-3xl"
        } border border-[#e7dfd4] bg-white px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 sm:p-6 shadow-2xl overflow-y-auto overflow-x-hidden no-scrollbar overscroll-contain`}
        style={{ willChange: "transform, opacity" }}
      >
        <div className="sticky top-0 z-10 -mx-5 sm:-mx-6 px-5 sm:px-6 pb-4 pt-1 bg-white flex items-center justify-between gap-4 border-b border-[#efe9e0]">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <button
            type="button"
            onClick={() => onCloseRef.current()}
            aria-label="Close modal"
            className="h-11 w-11 rounded-xl border border-[#e7dfd4] hover:border-orange-400 flex items-center justify-center text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="pt-4">{children}</div>
      </div>
    </div>,
    document.body
  );
}
