"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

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

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open || !mounted) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-sm p-0 sm:p-4 overscroll-contain"
    >
      <div
        className="absolute inset-0"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        className={`relative z-10 w-full ${
          size === "xl" ? "sm:max-w-4xl" : "sm:max-w-lg"
        } ${
          fullScreenMobile
            ? "h-[100dvh] sm:h-auto sm:max-h-[90dvh] rounded-none sm:rounded-3xl"
            : "max-h-[92dvh] rounded-t-3xl sm:rounded-3xl"
        } border border-[#e7dfd4] bg-white p-5 sm:p-6 shadow-2xl overflow-y-auto overflow-x-hidden no-scrollbar overscroll-contain pb-[calc(1.25rem+env(safe-area-inset-bottom))]`}
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#efe9e0]">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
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
