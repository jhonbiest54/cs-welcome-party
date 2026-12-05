"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { safeRandomId } from "@/lib/client/safe-id";
import {
  Bold,
  Eye,
  Heading2,
  Italic,
  Link2,
  List,
  Megaphone,
  Pin,
  PinOff,
  Send,
  Trash2,
} from "lucide-react";
import { Button, Card, Input, LoadMoreControls, Modal, Select, useToast } from "@/components/ui";
import { RichAnnouncementBody } from "@/components/notifications/RichAnnouncementBody";
import { AiDraftAssistant } from "@/components/ai/AiDraftAssistant";
import type { AnnouncementItem } from "@/lib/notifications/service";

function formatPktDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-PK", {
      timeZone: "Asia/Karachi",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AnnouncementsManagerClient({
  initialAnnouncements,
}: {
  initialAnnouncements: AnnouncementItem[];
}) {
  const router = useRouter();
  const { pushToast } = useToast();

  const [announcements, setAnnouncements] =
    useState<AnnouncementItem[]>(initialAnnouncements);

  useEffect(() => {
    setAnnouncements(initialAnnouncements);
  }, [initialAnnouncements]);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`admin-ann-views-${safeRandomId()}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "audit_log" },
        () => {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            router.refresh();
          }, 300);
        }
      )
      .subscribe();

    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [router]);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [priority, setPriority] = useState<"normal" | "urgent">("normal");
  const [publishing, setPublishing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pinningId, setPinningId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(8);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [viewTarget, setViewTarget] = useState<AnnouncementItem | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function applyFormat(
    kind: "bold" | "italic" | "heading" | "list" | "link"
  ) {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? message.length;
    const end = el.selectionEnd ?? message.length;
    const selected = message.slice(start, end);

    let insert = "";
    let nextCursorOffset = 0;

    if (kind === "bold") {
      const inner = selected || "bold text";
      insert = `**${inner}**`;
      nextCursorOffset = start + insert.length;
    } else if (kind === "italic") {
      const inner = selected || "italic text";
      insert = `*${inner}*`;
      nextCursorOffset = start + insert.length;
    } else if (kind === "heading") {
      const prefix = start > 0 && message[start - 1] !== "\n" ? "\n" : "";
      const inner = selected || "Section Heading";
      insert = `${prefix}## ${inner}`;
      nextCursorOffset = start + insert.length;
    } else if (kind === "list") {
      const prefix = start > 0 && message[start - 1] !== "\n" ? "\n" : "";
      const inner = selected || "List item";
      insert = `${prefix}- ${inner}`;
      nextCursorOffset = start + insert.length;
    } else {
      const label = selected || "Link";
      insert = `[${label}](https://)`;
      nextCursorOffset = start + insert.length - 1;
    }

    const nextMsg =
      message.slice(0, start) + insert + message.slice(end);
    setMessage(nextMsg);
    setPreviewMode(false);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursorOffset, nextCursorOffset);
    });
  }

  async function handlePublish(e: FormEvent) {
    e.preventDefault();
    setPublishing(true);
    try {
      const res = await fetch("/api/admin/announcements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, message, priority }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        announcement?: AnnouncementItem;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok || !json.announcement) {
        pushToast(json?.error ?? "Could not publish announcement.", "error");
        return;
      }

      setAnnouncements((prev) => [json.announcement!, ...prev]);
      setTitle("");
      setMessage("");
      setPriority("normal");
      pushToast("Announcement sent to all CR & GR portals!", "success");
      router.refresh();
    } finally {
      setPublishing(false);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      const res = await fetch("/api/admin/announcements", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        setAnnouncements((prev) => prev.filter((a) => a.id !== id));
        pushToast("Announcement removed.", "success");
        router.refresh();
      } else {
        pushToast("Could not delete announcement.", "error");
      }
    } finally {
      setDeletingId(null);
    }
  }

  async function handleTogglePin(id: string, nextPinned: boolean) {
    setPinningId(id);
    try {
      const res = await fetch("/api/admin/announcements", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, pinned: nextPinned }),
      });
      if (res.ok) {
        setAnnouncements((prev) =>
          prev
            .map((a) =>
              a.id === id
                ? { ...a, pinned: nextPinned, globalPinned: nextPinned }
                : a
            )
            .sort(
              (a, b) =>
                Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
                new Date(b.createdAt).getTime() -
                  new Date(a.createdAt).getTime()
            )
        );
        pushToast(
          nextPinned ? "Announcement pinned to top." : "Announcement unpinned.",
          "success"
        );
        router.refresh();
      } else {
        pushToast("Could not update pin state.", "error");
      }
    } finally {
      setPinningId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">
          CR &amp; GR Announcements
        </h1>
        <p className="text-sm text-slate-600">
          Broadcast notices that pop up immediately on every CR &amp; GR&apos;s
          screen and stay stored inside their Notification Bell.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card className="lg:col-span-5 p-5 space-y-4">
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-orange-600" />
            New Announcement for CRs &amp; GRs
          </h2>
          <AiDraftAssistant
            target="announcement"
            currentNotes={message || title}
            priority={priority}
            onInsert={({
              title: nextTitle,
              message: nextMessage,
              priority: nextPriority,
            }) => {
              setTitle(nextTitle);
              setMessage(nextMessage);
              setPriority(nextPriority);
              setPreviewMode(false);
            }}
          />
          <form onSubmit={handlePublish} className="space-y-3">
            <Input
              label="Headline / Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Final Cash Cutoff Tonight 8:00 PM"
              required
            />
            <Select
              label="Priority"
              value={priority}
              onChange={(e) =>
                setPriority(e.target.value as "normal" | "urgent")
              }
            >
              <option value="normal">Normal Notice</option>
              <option value="urgent">Urgent Notice</option>
            </Select>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-sm font-semibold text-slate-800">
                  Message
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => applyFormat("bold")}
                    title="Bold (**text**)"
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700 cursor-pointer"
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyFormat("italic")}
                    title="Italic (*text*)"
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700 cursor-pointer"
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyFormat("heading")}
                    title="Heading (## Heading)"
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700 cursor-pointer"
                  >
                    <Heading2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyFormat("list")}
                    title="Bullet list (- item)"
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700 cursor-pointer"
                  >
                    <List className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyFormat("link")}
                    title="Insert link ([text](url))"
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700 cursor-pointer"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewMode((p) => !p)}
                    className={`h-7 px-2 inline-flex items-center justify-center rounded-lg border text-[11px] font-bold cursor-pointer ${
                      previewMode
                        ? "border-orange-400 bg-orange-50 text-orange-800"
                        : "border-[#dfd7cb] bg-white text-slate-600 hover:border-orange-300"
                    }`}
                  >
                    {previewMode ? "Edit" : "Preview"}
                  </button>
                </div>
              </div>
              {previewMode ? (
                <div className="min-h-[108px] w-full rounded-xl border border-[#dfd7cb] bg-[#faf8f5] p-3">
                  {message.trim() ? (
                    <RichAnnouncementBody message={message} />
                  ) : (
                    <p className="text-xs text-slate-400">
                      Nothing to preview yet.
                    </p>
                  )}
                </div>
              ) : (
                <textarea
                  ref={textareaRef}
                  rows={5}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write instructions for CRs & GRs. Pasted links become clickable; WhatsApp group links become a clean 'Join Group' button."
                  className="w-full rounded-xl border border-[#dfd7cb] bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
                />
              )}
              <p className="text-[11px] text-slate-500">
                Pasted URLs become clickable. WhatsApp invite links ({" "}
                <span className="font-mono-code">chat.whatsapp.com/...</span> )
                render as a crisp <strong>Join Group</strong> button.
              </p>
            </div>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              loading={publishing}
            >
              <Send className="h-4 w-4" />
              Send Announcement to CRs &amp; GRs
            </Button>
          </form>
        </Card>

        <Card className="lg:col-span-7 p-5 space-y-4">
          <h2 className="text-base font-extrabold text-slate-900">
            Active Announcements ({announcements.length})
          </h2>

          {announcements.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              No active announcements published yet.
            </p>
          ) : (
            <div className="space-y-3">
              {announcements.slice(0, visibleCount).map((a) => {
                const isLong =
                  a.message.length > 160 || a.message.split("\n").length > 3;
                const isExpanded = Boolean(expandedIds[a.id]);
                const displayMsg =
                  isLong && !isExpanded
                    ? `${a.message.slice(0, 160).trimEnd()}...`
                    : a.message;

                return (
                <div
                  key={a.id}
                  className="relative isolate overflow-hidden [contain:layout_paint] [transform:translateZ(0)] min-w-0 max-w-full rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3.5 sm:p-4 space-y-3 text-xs"
                >
                  <div className="space-y-2.5 pb-2.5 border-b border-[#e7dfd4]/80">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        {a.pinned && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase text-amber-800">
                            <Pin className="h-2.5 w-2.5" />
                            Pinned
                          </span>
                        )}
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono-code text-[10px] font-bold uppercase ${
                            a.priority === "urgent"
                              ? "border-rose-200 bg-rose-50 text-rose-700"
                              : "border-orange-200 bg-orange-50 text-orange-800"
                          }`}
                        >
                          {a.priority}
                        </span>
                        <button
                          type="button"
                          onClick={() => setViewTarget(a)}
                          aria-label="View CRs & GRs who saw this announcement"
                          title="View CRs & GRs who read this notice"
                          className="inline-flex items-center gap-1 rounded-full border border-[#dfd7cb] bg-white hover:border-orange-300 px-2.5 py-0.5 font-mono-code text-[11px] font-bold text-slate-700 hover:text-orange-700 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5 text-slate-500" />
                          <span>{a.ackCount ?? 0}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={pinningId === a.id}
                          onClick={() => handleTogglePin(a.id, !a.pinned)}
                          className={`min-h-[32px] px-2.5 text-[11px] whitespace-nowrap ${
                            a.pinned
                              ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                              : ""
                          }`}
                        >
                          {a.pinned ? (
                            <PinOff className="h-3 w-3 shrink-0" />
                          ) : (
                            <Pin className="h-3 w-3 shrink-0" />
                          )}
                          {a.pinned ? "Unpin" : "Pin"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={deletingId === a.id}
                          onClick={() => handleDelete(a.id)}
                          className="min-h-[32px] px-2.5 text-[11px] border-rose-200 text-rose-700 hover:bg-rose-50 whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="h-3 w-3 shrink-0" />
                          Remove
                        </Button>
                      </div>
                    </div>

                    <h3 className="w-full text-sm sm:text-base font-extrabold text-slate-900 leading-snug break-words">
                      {a.title}
                    </h3>
                  </div>

                  <div className="pt-0.5 min-w-0 max-w-full">
                    <RichAnnouncementBody
                      message={displayMsg}
                      fullMessage={a.message}
                      compact
                    />
                  </div>
                  {isLong && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [a.id]: !prev[a.id],
                        }))
                      }
                      className="text-[11px] font-bold text-orange-700 hover:underline cursor-pointer"
                    >
                      {isExpanded ? "Show less" : "Read more"}
                    </button>
                  )}
                  <p className="text-[11px] text-slate-500 font-medium">
                    By {a.createdByName} · {formatPktDateTime(a.createdAt)} PKT
                  </p>
                </div>
                );
              })}
              <LoadMoreControls
                totalItems={announcements.length}
                visibleCount={visibleCount}
                step={8}
                onLoadMore={() => setVisibleCount((v) => v + 8)}
                onShowAll={() => setVisibleCount(announcements.length)}
              />
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={viewTarget !== null}
        onClose={() => setViewTarget(null)}
        title={`Viewed By (${viewTarget?.ackCount ?? 0})`}
        size="md"
      >
        <div className="space-y-2 max-w-full">
          {!viewTarget?.views || viewTarget.views.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              No CR has opened/acknowledged this notice yet.
            </p>
          ) : (
            <div className="divide-y divide-[#ede4d8] rounded-2xl border border-[#ede4d8] bg-[#faf8f5]">
              {viewTarget.views.map((v) => (
                <div
                  key={v.staffId}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">
                      {v.fullName}
                    </p>
                    {v.classLabel && (
                      <p className="font-mono-code text-[11px] text-slate-500">
                        {v.classLabel}
                      </p>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
                    {formatPktDateTime(v.seenAt)} PKT
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
