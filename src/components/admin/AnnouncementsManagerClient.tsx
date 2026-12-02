"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, Megaphone, Send, Trash2 } from "lucide-react";
import { Button, Card, Input, LoadMoreControls, Modal, Select, useToast } from "@/components/ui";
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
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [priority, setPriority] = useState<"normal" | "urgent">("normal");
  const [publishing, setPublishing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(8);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [viewTarget, setViewTarget] = useState<AnnouncementItem | null>(null);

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
      pushToast("Announcement sent to all CR portals!", "success");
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">
          CR Announcements
        </h1>
        <p className="text-sm text-slate-600">
          Broadcast notices that pop up immediately on every CR&apos;s screen
          and stay stored inside their Notification Bell.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <Card className="lg:col-span-5 p-5 space-y-4">
          <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-orange-600" />
            New Announcement for CRs
          </h2>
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
              <label className="block text-sm font-semibold text-slate-800">
                Message
              </label>
              <textarea
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write clear instructions for Class Representatives..."
                className="w-full rounded-xl border border-[#dfd7cb] bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              loading={publishing}
            >
              <Send className="h-4 w-4" />
              Send Announcement to CRs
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
                  className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-4 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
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
                          aria-label="View CRs who saw this announcement"
                          title="View CRs who read this notice"
                          className="inline-flex items-center gap-1 rounded-full border border-[#dfd7cb] bg-white hover:border-orange-300 px-2.5 py-0.5 font-mono-code text-[11px] font-bold text-slate-700 hover:text-orange-700 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5 text-slate-500" />
                          <span>{a.ackCount ?? 0}</span>
                        </button>
                      </div>
                      <p className="text-sm font-extrabold text-slate-900">
                        {a.title}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={deletingId === a.id}
                      onClick={() => handleDelete(a.id)}
                      className="border-rose-200 text-rose-700 hover:bg-rose-50 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </Button>
                  </div>
                  <p className="text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
                    {displayMsg}
                  </p>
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
