"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { Skeleton } from "@/components/ui/Skeleton";
import type {
  AiDraftRequestBody,
  AiDraftResponseBody,
} from "@/lib/ai/types";

export interface AiDraftAssistantProps {
  target: "announcement" | "direct_message";
  currentNotes?: string;
  priority?: "normal" | "urgent";
  recipientCrStaffId?: string;
  onInsert: (draft: {
    title: string;
    message: string;
    priority: "normal" | "urgent";
  }) => void;
}

const MAX_NOTES_CHARS = 1500;

export function AiDraftAssistant({
  target,
  currentNotes = "",
  priority = "normal",
  recipientCrStaffId,
  onInsert,
}: AiDraftAssistantProps) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<"en" | "ur">("en");
  const [notes, setNotes] = useState("");
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState<{
    title: string;
    message: string;
    priority: "normal" | "urgent";
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const abortInFlight = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  // Reset state and abort in-flight request when target recipient changes
  useEffect(() => {
    abortInFlight();
    setGenerating(false);
    setDraft(null);
    setErrorMsg(null);
    setNotes("");
    setOpen(false);
  }, [recipientCrStaffId, abortInFlight]);

  // Abort active request when panel closes or component unmounts
  useEffect(() => {
    if (!open) {
      abortInFlight();
      setGenerating(false);
    }
  }, [open, abortInFlight]);

  useEffect(() => {
    return () => {
      abortInFlight();
    };
  }, [abortInFlight]);

  function handleToggle() {
    if (!open) {
      if (!notes.trim() && currentNotes.trim()) {
        setNotes(currentNotes.trim().slice(0, MAX_NOTES_CHARS));
      }
      setErrorMsg(null);
      setOpen(true);
    } else {
      abortInFlight();
      setGenerating(false);
      setOpen(false);
    }
  }

  function handleUseCurrentText() {
    const trimmed = currentNotes.trim().slice(0, MAX_NOTES_CHARS);
    if (!trimmed) return;
    setNotes(trimmed);
    setErrorMsg(null);
  }

  async function handleGenerate() {
    if (generating) return;

    const effectiveNotes = (
      notes.trim() || currentNotes.trim()
    ).slice(0, MAX_NOTES_CHARS);

    if (!notes.trim() && effectiveNotes) {
      setNotes(effectiveNotes);
    }

    if (effectiveNotes.length < 3) {
      setErrorMsg(
        "Enter at least 3 characters of rough notes (or type in the editor first)."
      );
      return;
    }

    abortInFlight();
    const controller = new AbortController();
    abortRef.current = controller;

    setGenerating(true);
    setErrorMsg(null);

    try {
      const payload: AiDraftRequestBody = {
        target,
        language,
        notes: effectiveNotes,
        priority,
        recipientContext: recipientCrStaffId
          ? { crStaffId: recipientCrStaffId }
          : undefined,
      };

      const res = await fetch("/api/ai/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      const data = (await res.json().catch(() => null)) as
        | (AiDraftResponseBody & { error?: string })
        | { error?: string }
        | null;

      if (controller.signal.aborted) return;

      if (!res.ok || !data || !("ok" in data) || !data.ok) {
        if (res.status === 429) {
          setErrorMsg(
            data?.error ||
              "AI draft rate limit reached. Please wait a bit or type directly."
          );
        } else if (res.status === 503) {
          setErrorMsg(
            data?.error ||
              "AI draft helper is temporarily unavailable. Please type manually."
          );
        } else {
          setErrorMsg(
            data?.error || "Could not generate a draft right now. Please try again."
          );
        }
        return;
      }

      setDraft({
        title: data.title,
        message: data.message,
        priority: data.priority,
      });
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      setErrorMsg("Network error reaching AI draft helper.");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setGenerating(false);
      }
    }
  }

  function handleInsertDraft() {
    if (!draft) return;
    onInsert(draft);
    setOpen(false);
  }

  const hasCurrentNotes = currentNotes.trim().length > 0;
  const actionLabel = hasCurrentNotes ? "Polish Notes" : "Generate Draft";

  return (
    <div className="rounded-2xl border border-orange-200/90 bg-white overflow-hidden shadow-2xs">
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#faf8f5]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-6 w-6 rounded-lg bg-[#FF6B00] text-white flex items-center justify-center shrink-0">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <span className="text-xs font-extrabold text-slate-900 truncate">
            AI Polish / Draft
          </span>
        </div>

        <button
          type="button"
          onClick={handleToggle}
          aria-expanded={open}
          className="min-h-[30px] inline-flex items-center gap-1 rounded-xl bg-[#FF6B00] hover:bg-[#e66000] px-2.5 py-1 text-[11px] font-bold text-white shadow-2xs transition-colors cursor-pointer shrink-0"
        >
          <span>{open ? "Close" : "AI Polish / Draft"}</span>
          {open ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {open && (
        <div className="p-3 space-y-2.5 border-t border-[#efe9e0] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Draft language"
              className="inline-flex rounded-xl border border-[#e7dfd4] bg-[#faf8f5] p-0.5"
            >
              {(
                [
                  { value: "en", label: "English" },
                  { value: "ur", label: "اردو (Urdu)" },
                ] as const
              ).map((opt) => {
                const active = language === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLanguage(opt.value)}
                    className={`min-h-[28px] rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                      active
                        ? "bg-[#FF6B00] text-white shadow-2xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {hasCurrentNotes && (
              <button
                type="button"
                onClick={handleUseCurrentText}
                className="min-h-[28px] inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-[#faf8f5] hover:border-orange-300 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:text-[#FF6B00] transition-colors cursor-pointer"
              >
                <Wand2 className="h-3 w-3" />
                <span>Polish current text</span>
              </button>
            )}
          </div>

          <div className="space-y-1">
            <textarea
              rows={3}
              value={notes}
              maxLength={MAX_NOTES_CHARS}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                target === "announcement"
                  ? "Write rough bullet points (e.g. 'cash cutoff tonight 8pm, upload clear receipt, passes unlock tomorrow')..."
                  : "Write rough notes for this CR/GR (e.g. 'please settle pending 4000 PKR before 6pm')..."
              }
              aria-label="Rough notes for AI draft"
              className="w-full rounded-xl border border-[#e7dfd4] bg-[#faf8f5] px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#FF6B00]"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-code text-[10px] text-slate-400">
                {notes.length}/{MAX_NOTES_CHARS}
              </span>
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerate()}
                className="min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-[#FF6B00] hover:bg-[#e66000] disabled:opacity-55 disabled:pointer-events-none px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs transition-colors cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{generating ? "Drafting..." : actionLabel}</span>
              </button>
            </div>
          </div>

          {generating && (
            <div className="rounded-xl border border-[#ede4d8] bg-[#faf8f5] p-3 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-5/6" />
            </div>
          )}

          {!generating && errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-800 flex items-start gap-2"
            >
              <AlertCircle className="h-3.5 w-3.5 text-rose-600 shrink-0 mt-0.5" />
              <span className="flex-1">{errorMsg}</span>
            </div>
          )}

          {!generating && draft && (
            <div className="rounded-xl border border-orange-200 bg-[#faf8f5] p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#FF6B00]">
                  Draft Preview
                </span>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                      draft.priority === "urgent"
                        ? "border-rose-200 bg-rose-50 text-rose-700"
                        : "border-orange-200 bg-orange-50 text-orange-800"
                    }`}
                  >
                    {draft.priority}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraft(null)}
                    aria-label="Discard draft preview"
                    className="h-6 w-6 rounded-md border border-[#e7dfd4] bg-white text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="space-y-1 rounded-lg border border-[#e7dfd4] bg-white p-2.5">
                <p dir="auto" className="font-extrabold text-slate-900">
                  {draft.title}
                </p>
                <p
                  dir="auto"
                  className="text-slate-700 whitespace-pre-wrap leading-relaxed"
                >
                  {draft.message}
                </p>
              </div>

              <button
                type="button"
                onClick={handleInsertDraft}
                className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FF6B00] hover:bg-[#e66000] px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition-colors cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Insert into Editor</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
