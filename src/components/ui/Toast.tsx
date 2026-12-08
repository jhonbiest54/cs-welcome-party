"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

type ToastKind = "success" | "error" | "info";

interface ToastItem {
  id: string;
  kind: ToastKind;
  message: string;
}

interface ToastContextValue {
  pushToast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, kind: ToastKind = "info") => {
      const id = Math.random().toString(36).slice(2, 10);
      setItems((prev) => [...prev.slice(-3), { id, kind, message }]);
      setTimeout(() => dismiss(id), 4200);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 sm:bottom-5 right-4 left-4 sm:left-auto sm:w-96 z-50 flex flex-col gap-2"
      >
        {items.map((item) => (
          <div
            key={item.id}
            style={{ willChange: "transform, opacity" }}
            className={`pointer-events-auto animate-[gpu-fade-slide-up_160ms_cubic-bezier(0.22,1,0.36,1)] flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm shadow-xl backdrop-blur-xl ${
              item.kind === "success"
                ? "border-emerald-300 bg-white text-emerald-950"
                : item.kind === "error"
                ? "border-rose-300 bg-rose-50 text-rose-950"
                : "border-[#dfd7cb] bg-white text-slate-900"
            }`}
          >
            {item.kind === "success" ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : item.kind === "error" ? (
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <Info className="h-4 w-4 text-orange-600 shrink-0 mt-0.5" />
            )}
            <span className="flex-1 leading-snug">{item.message}</span>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return ctx;
}
