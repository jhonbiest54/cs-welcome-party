"use client";

import { useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Clock,
  Eye,
  Megaphone,
  MessageSquarePlus,
  Rocket,
  Send,
  Trash2,
} from "lucide-react";
import { Button, Card, Input, Select, useToast } from "@/components/ui";
import type {
  RegistrationCampaignState,
  StudentAnnouncementItem,
  StudentFeedbackItem,
} from "@/lib/notifications/student-portal";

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

export function StudentCampaignTab({
  initialCampaign,
  initialAnnouncements,
}: {
  initialCampaign: RegistrationCampaignState;
  initialAnnouncements: StudentAnnouncementItem[];
}) {
  const { pushToast } = useToast();
  const [campaign, setCampaign] =
    useState<RegistrationCampaignState>(initialCampaign);
  const [savingCampaign, setSavingCampaign] = useState(false);

  const [announcements, setAnnouncements] =
    useState<StudentAnnouncementItem[]>(initialAnnouncements);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [priority, setPriority] = useState<"normal" | "urgent">("normal");
  const [publishing, setPublishing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function persistCampaign(nextCampaign: RegistrationCampaignState) {
    setSavingCampaign(true);
    try {
      const res = await fetch("/api/admin/student-campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "campaign",
          active: nextCampaign.active,
          headline: nextCampaign.headline,
          message: nextCampaign.message,
          deadlineText: nextCampaign.deadlineText,
          targetLabel: nextCampaign.targetLabel,
          ctaLabel: nextCampaign.ctaLabel,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        campaign?: RegistrationCampaignState;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.campaign) {
        pushToast(json?.error ?? "Could not save campaign.", "error");
        return false;
      }
      setCampaign(json.campaign);
      pushToast(
        json.campaign.active
          ? "Registration Campaign is now LIVE for students!"
          : "Registration Campaign saved (paused).",
        "success"
      );
      return true;
    } catch {
      pushToast("Network error saving campaign.", "error");
      return false;
    } finally {
      setSavingCampaign(false);
    }
  }

  async function handleSaveCampaign(e: FormEvent) {
    e.preventDefault();
    await persistCampaign(campaign);
  }

  async function handleToggleCampaignActive() {
    if (savingCampaign) return;
    const next = { ...campaign, active: !campaign.active };
    setCampaign(next);
    const ok = await persistCampaign(next);
    if (!ok) {
      setCampaign(campaign);
    }
  }

  async function handlePublishAnnouncement(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setPublishing(true);
    try {
      const res = await fetch("/api/admin/student-campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "announcement",
          title: title.trim(),
          message: message.trim(),
          priority,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        announcement?: StudentAnnouncementItem;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok || !json.announcement) {
        pushToast(json?.error ?? "Could not publish student notice.", "error");
        return;
      }
      setAnnouncements((prev) => [json.announcement!, ...prev]);
      setTitle("");
      setMessage("");
      setPriority("normal");
      pushToast("Student announcement published!", "success");
    } catch {
      pushToast("Network error publishing student notice.", "error");
    } finally {
      setPublishing(false);
    }
  }

  async function handleDeleteAnnouncement(id: string) {
    setDeletingId(id);
    try {
      const res = await fetch("/api/admin/student-campaign", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        pushToast("Could not delete notice.", "error");
        return;
      }
      setAnnouncements((prev) => prev.filter((a) => a.id !== id));
      pushToast("Student notice removed.", "success");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Registration Campaign Card */}
      <Card className="p-5 sm:p-6 space-y-4 border-orange-200 bg-gradient-to-br from-[#fffaf5] via-white to-white">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Rocket className="w-5 h-5 text-orange-600" />
              <span>Student Registration Campaign</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">
              Show a live call-to-action banner on the Student Status Portal nudging students to complete registration &amp; fee submission before passes open.
            </p>
          </div>

          <button
            type="button"
            disabled={savingCampaign}
            onClick={() => void handleToggleCampaignActive()}
            className={`self-start sm:self-center rounded-full border px-3.5 py-1.5 text-xs font-extrabold cursor-pointer disabled:opacity-60 ${
              campaign.active
                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                : "border-slate-300 bg-slate-100 text-slate-700"
            }`}
          >
            {savingCampaign
              ? "Saving..."
              : campaign.active
                ? "Campaign LIVE (Click to Pause)"
                : "Campaign Paused (Click to Launch)"}
          </button>
        </div>

        <form onSubmit={handleSaveCampaign} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Campaign Headline"
              value={campaign.headline}
              onChange={(e) =>
                setCampaign((p) => ({ ...p, headline: e.target.value }))
              }
              required
            />
            <Input
              label="Deadline / Schedule Label"
              value={campaign.deadlineText}
              onChange={(e) =>
                setCampaign((p) => ({ ...p, deadlineText: e.target.value }))
              }
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Target Scope"
              value={campaign.targetLabel}
              onChange={(e) =>
                setCampaign((p) => ({ ...p, targetLabel: e.target.value }))
              }
              required
            />
            <Input
              label="Button Text (CTA)"
              value={campaign.ctaLabel}
              onChange={(e) =>
                setCampaign((p) => ({ ...p, ctaLabel: e.target.value }))
              }
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Campaign Message
            </label>
            <textarea
              rows={3}
              required
              value={campaign.message}
              onChange={(e) =>
                setCampaign((p) => ({ ...p, message: e.target.value }))
              }
              className="w-full rounded-xl border border-[#dfd7cb] bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <Button type="submit" variant="primary" loading={savingCampaign}>
            Save &amp; Update Campaign
          </Button>
        </form>
      </Card>

      {/* Publish Student Announcement */}
      <Card className="p-5 sm:p-6 space-y-4">
        <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-orange-600" />
          <span>Publish Student Announcement</span>
        </h2>

        <form onSubmit={handlePublishAnnouncement} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <Input
                label="Announcement Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Passes Will Open After Registrations Close"
                required
              />
            </div>
            <Select
              label="Priority"
              value={priority}
              onChange={(e) =>
                setPriority(e.target.value as "normal" | "urgent")
              }
            >
              <option value="normal">Normal</option>
              <option value="urgent">Urgent</option>
            </Select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Message for Students
            </label>
            <textarea
              rows={3}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write clear instructions or updates for students..."
              className="w-full rounded-xl border border-[#dfd7cb] bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-orange-500 focus:outline-none"
            />
          </div>

          <Button type="submit" variant="primary" loading={publishing}>
            <Send className="w-4 h-4" />
            Publish to Students
          </Button>
        </form>
      </Card>

      {/* Active Student Announcements List */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
          Published Student Announcements ({announcements.length})
        </h3>
        {announcements.length === 0 ? (
          <Card className="p-6 text-sm text-slate-500">
            No student announcements published yet.
          </Card>
        ) : (
          announcements.map((item) => (
            <Card key={item.id} className="p-4 flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                      item.priority === "urgent"
                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                        : "bg-orange-50 text-orange-700 border border-orange-200"
                    }`}
                  >
                    {item.priority}
                  </span>
                  <span className="text-sm font-bold text-slate-900">
                    {item.title}
                  </span>
                </div>
                <p className="text-sm text-slate-700 whitespace-pre-wrap break-words">
                  {item.message}
                </p>
                <p className="text-[11px] text-slate-400">
                  By {item.createdByName} · {formatPktDateTime(item.createdAt)} PKT
                </p>
              </div>
              <button
                type="button"
                disabled={deletingId === item.id}
                onClick={() => void handleDeleteAnnouncement(item.id)}
                className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                aria-label="Delete announcement"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}

export function StudentFeedbackInboxTab({
  initialItems,
}: {
  initialItems: StudentFeedbackItem[];
}) {
  const { pushToast } = useToast();
  const [items, setItems] = useState<StudentFeedbackItem[]>(initialItems);
  const [filter, setFilter] = useState<"all" | "open" | "reviewed" | "resolved">(
    "all"
  );
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const filtered = items.filter((item) =>
    filter === "all" ? true : item.status === filter
  );

  async function handleSetStatus(
    id: string,
    status: "open" | "reviewed" | "resolved"
  ) {
    setUpdatingId(id);
    try {
      const res = await fetch("/api/admin/student-feedback", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      if (!res.ok) {
        pushToast("Could not update feedback status.", "error");
        return;
      }
      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, status, updatedAt: new Date().toISOString() }
            : item
        )
      );
      pushToast(`Marked as ${status}.`, "success");
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <MessageSquarePlus className="w-5 h-5 text-orange-600" />
            <span>Student Feedback &amp; Issues Inbox ({items.length})</span>
          </h2>
          <p className="text-xs sm:text-sm text-slate-600">
            Review registration or payment questions submitted directly by students.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(["all", "open", "reviewed", "resolved"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold border capitalize cursor-pointer ${
                filter === st
                  ? "border-orange-600 bg-orange-600 text-white"
                  : "border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300"
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          No student feedback messages in this view.
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <Card key={item.id} className="p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    {item.fullName}
                  </span>
                  {item.regId && (
                    <span className="font-mono-code text-xs text-slate-600 bg-[#faf8f5] border border-[#e7dfd4] px-2 py-0.5 rounded-full">
                      {item.regId}
                    </span>
                  )}
                  <span className="rounded-full bg-orange-50 border border-orange-200 px-2 py-0.5 text-[10.5px] font-bold uppercase text-orange-700">
                    {item.category}
                  </span>
                </div>

                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize border ${
                    item.status === "resolved"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : item.status === "reviewed"
                        ? "bg-blue-50 text-blue-700 border-blue-200"
                        : "bg-amber-50 text-amber-800 border-amber-200"
                  }`}
                >
                  {item.status === "resolved" ? (
                    <CheckCircle2 className="w-3 h-3" />
                  ) : item.status === "reviewed" ? (
                    <Eye className="w-3 h-3" />
                  ) : (
                    <Clock className="w-3 h-3" />
                  )}
                  {item.status}
                </span>
              </div>

              <p className="text-sm text-slate-700 whitespace-pre-wrap break-words">
                {item.message}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#efe7dc]">
                <span className="text-[11px] text-slate-400">
                  Submitted {formatPktDateTime(item.createdAt)} PKT
                </span>
                <div className="flex items-center gap-2">
                  {item.status !== "reviewed" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={updatingId === item.id}
                      onClick={() => void handleSetStatus(item.id, "reviewed")}
                    >
                      Mark Reviewed
                    </Button>
                  )}
                  {item.status !== "resolved" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      loading={updatingId === item.id}
                      onClick={() => void handleSetStatus(item.id, "resolved")}
                    >
                      Mark Resolved
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
