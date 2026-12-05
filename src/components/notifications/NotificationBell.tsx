"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  BellOff,
  CheckCheck,
  Loader2,
  Megaphone,
  MessageSquare,
  Pin,
  PinOff,
  RefreshCw,
} from "lucide-react";
import {
  enableBrowserNotifications,
  getBrowserNotificationPref,
  sendBrowserNotification,
  setBrowserNotificationPref,
} from "@/lib/client/browser-notify";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { safeRandomId } from "@/lib/client/safe-id";
import { Modal, LoadMoreControls, useToast } from "@/components/ui";
import { RichAnnouncementBody } from "@/components/notifications/RichAnnouncementBody";
import type {
  AnnouncementItem,
  AppNotificationItem,
} from "@/lib/notifications/service";

function formatPktShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-PK", {
      timeZone: "Asia/Karachi",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

export function NotificationBell({
  userId,
  audience,
  onNewAnnouncements,
}: {
  userId: string;
  audience: "cr" | "admin";
  onNewAnnouncements?: (items: AnnouncementItem[]) => void;
}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const storageKey = `awkum_browser_notify_${audience}_${userId}`;

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [visibleCount, setVisibleCount] = useState(8);
  const [loading, setLoading] = useState(false);
  const [browserEnabled, setBrowserEnabled] = useState(false);
  const [togglingNotify, setTogglingNotify] = useState(false);
  const [notifyHint, setNotifyHint] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [pinningId, setPinningId] = useState<string | null>(null);

  const seenIdsRef = useRef<Set<string> | null>(null);
  const seenAnnouncementSentRef = useRef<Set<string>>(new Set());
  const browserEnabledRef = useRef(false);
  const fetchInFlightRef = useRef<Promise<void> | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const recordAnnouncementSeen = useCallback(
    (itemId: string) => {
      if (audience !== "cr" || !itemId.startsWith("ann-")) return;
      const announcementId = itemId.slice(4);
      if (!announcementId || seenAnnouncementSentRef.current.has(announcementId)) {
        return;
      }
      seenAnnouncementSentRef.current.add(announcementId);
      fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "seen_announcement", announcementId }),
        keepalive: true,
      }).catch(() => undefined);
    },
    [audience]
  );

  async function handleTogglePin(itemId: string, nextPinned: boolean) {
    if (!itemId.startsWith("ann-")) return;
    const announcementId = itemId.slice(4);
    if (!announcementId) return;

    setPinningId(itemId);
    setItems((prev) =>
      prev
        .map((it) => (it.id === itemId ? { ...it, pinned: nextPinned } : it))
        .sort(
          (a, b) =>
            Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
    );
    try {
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_pin",
          announcementId,
          pinned: nextPinned,
        }),
      });
      if (!res.ok) {
        pushToast("Could not update pin state.", "error");
        void fetchFeed(true);
      }
    } finally {
      setPinningId(null);
    }
  }

  useEffect(() => {
    const enabled =
      getBrowserNotificationPref(storageKey) &&
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "granted";
    setBrowserEnabled(enabled);
    browserEnabledRef.current = enabled;
  }, [storageKey]);

  const fetchFeed = useCallback(
    async (notifyNew = true) => {
      if (fetchInFlightRef.current) {
        return fetchInFlightRef.current;
      }
      const run = (async () => {
        try {
          const res = await fetch("/api/notifications", { cache: "no-store" });
          if (!res.ok) return;
          const json = (await res.json().catch(() => null)) as {
            ok?: boolean;
            items?: AppNotificationItem[];
            unreadCount?: number;
            announcements?: AnnouncementItem[];
          } | null;

          if (!json?.ok || !Array.isArray(json.items)) return;

          const nextItems = json.items;
          if (seenIdsRef.current === null) {
            seenIdsRef.current = new Set(nextItems.map((i) => i.id));
          } else {
            const fresh = nextItems.filter(
              (i) => !seenIdsRef.current!.has(i.id) && !i.read
            );
            for (const f of nextItems) seenIdsRef.current.add(f.id);

            if (notifyNew && fresh.length > 0 && browserEnabledRef.current) {
              const top = fresh[0];
              sendBrowserNotification(top.title, top.body, top.id);
            }
          }

          setItems(nextItems);
          setUnreadCount(json.unreadCount ?? 0);
          if (onNewAnnouncements && Array.isArray(json.announcements)) {
            onNewAnnouncements(json.announcements);
          }
        } catch {
          // silent background sync
        } finally {
          fetchInFlightRef.current = null;
        }
      })();
      fetchInFlightRef.current = run;
      return run;
    },
    [onNewAnnouncements]
  );

  useEffect(() => {
    void fetchFeed(false);
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchFeed(true);
      }
    }, 15000);

    const scheduleFeedSync = () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        void fetchFeed(true);
      }, 250);
    };

    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel(`notify-bell-${audience}-${userId}-${safeRandomId()}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "audit_log" },
        (payload) => {
          const row = (payload.new ?? {}) as {
            action?: string;
            staff_id?: string | null;
            target_id?: string | null;
          };
          const act = row.action ?? "";
          if (
            act === "CR_ANNOUNCEMENT_SEEN" ||
            act === "CR_ANNOUNCEMENT_ACK" ||
            act === "CR_CREDENTIAL_SNAPSHOT"
          ) {
            return;
          }
          if (
            audience === "cr" &&
            !act.startsWith("CR_ANNOUNCEMENT") &&
            row.staff_id !== userId &&
            row.target_id !== userId &&
            act !== "CR_TRANSFER_APPROVED" &&
            act !== "CR_TRANSFER_REJECTED"
          ) {
            return;
          }
          scheduleFeedSync();
        }
      )
      .on(
        "postgres_changes",
        audience === "cr"
          ? {
              event: "*",
              schema: "public",
              table: "cr_transfers",
              filter: `cr_staff_id=eq.${userId}`,
            }
          : { event: "*", schema: "public", table: "cr_transfers" },
        scheduleFeedSync
      )
      .subscribe();

    const onManualSync = () => {
      scheduleFeedSync();
    };
    window.addEventListener("awkum-sync-notifications", onManualSync);

    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      window.removeEventListener("awkum-sync-notifications", onManualSync);
      clearInterval(interval);
      supabase.removeChannel(channel);
    };
  }, [audience, userId, fetchFeed]);

  async function handleToggleBrowserNotify() {
    setNotifyHint(null);
    if (browserEnabled) {
      setBrowserNotificationPref(storageKey, false);
      setBrowserEnabled(false);
      browserEnabledRef.current = false;
      pushToast("Browser notifications paused for this device.", "info");
      return;
    }

    setTogglingNotify(true);
    try {
      const res = await enableBrowserNotifications(storageKey);
      if (!res.ok) {
        const msg = res.reason ?? "Could not enable browser notifications.";
        setNotifyHint(msg);
        pushToast(msg, "error");
        return;
      }
      setBrowserEnabled(true);
      browserEnabledRef.current = true;
      pushToast("Browser notifications activated!", "success");
    } finally {
      setTogglingNotify(false);
    }
  }

  async function handleMarkAllRead() {
    setLoading(true);
    try {
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "mark_all_read" }),
      });
      if (res.ok) {
        setItems((prev) => prev.map((i) => ({ ...i, read: true })));
        setUnreadCount(0);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void fetchFeed(false);
        }}
        aria-label="Notifications & Announcements"
        title="Notifications & Announcements"
        className="relative min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-[#dfd7cb] bg-white text-slate-700 hover:border-orange-300 hover:text-orange-700 transition-colors cursor-pointer shrink-0"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-600 text-white font-mono-code text-[10px] font-extrabold inline-flex items-center justify-center shadow-xs">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Notifications & Announcements"
        size="md"
        fullScreenMobile
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#ede4d8] bg-[#faf8f5] p-3 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {browserEnabled ? (
                  <Bell className="h-4 w-4 text-emerald-600 shrink-0" />
                ) : (
                  <BellOff className="h-4 w-4 text-slate-500 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">
                    Browser Notifications: {browserEnabled ? "ON" : "OFF"}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {audience === "admin"
                      ? "Alert on CR requests & new registrations"
                      : "Alert on submissions, approvals & announcements"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={togglingNotify}
                onClick={handleToggleBrowserNotify}
                className={`min-h-[34px] inline-flex items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors cursor-pointer shrink-0 disabled:opacity-65 ${
                  browserEnabled
                    ? "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                    : "bg-orange-600 text-white hover:bg-orange-700"
                }`}
              >
                {togglingNotify && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {togglingNotify
                  ? "Allowing..."
                  : browserEnabled
                    ? "Turn Off"
                    : "Turn On"}
              </button>
            </div>
            {notifyHint && (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-900 leading-relaxed">
                {notifyHint}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Inbox ({items.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void fetchFeed(false)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-orange-700 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#dfd7cb] bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-orange-300 cursor-pointer"
                >
                  <CheckCheck className="h-3 w-3 text-emerald-600" />
                  Mark all read
                </button>
              )}
            </div>
          </div>

          {items.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No notifications or announcements yet.
            </p>
          ) : (
            <div className="space-y-2.5 overflow-x-hidden">
              {items.slice(0, visibleCount).map((n) => {
                const isLong =
                  n.body.length > 140 || n.body.split("\n").length > 3;
                const isExpanded = Boolean(expandedIds[n.id]);
                const previewText =
                  isLong && !isExpanded
                    ? `${n.body.slice(0, 140).trimEnd()}...`
                    : n.body;

                return (
                  <div
                    key={n.id}
                    onClick={() => {
                      if (n.kind === "announcement") {
                        recordAnnouncementSeen(n.id);
                      }
                      if (n.href) {
                        setOpen(false);
                        router.push(n.href);
                      }
                    }}
                    className={`min-w-0 max-w-full overflow-hidden rounded-2xl border p-3.5 text-xs space-y-1.5 transition-colors break-words ${
                      n.href || n.kind === "announcement"
                        ? "cursor-pointer hover:border-orange-300"
                        : ""
                    } ${
                      !n.read
                        ? "border-orange-300 bg-orange-50/70"
                        : "border-[#ede4d8] bg-[#faf8f5]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-slate-900 flex items-start gap-1.5 min-w-0">
                        {n.kind === "announcement" && (
                          <Megaphone className="h-3.5 w-3.5 text-orange-600 shrink-0 mt-0.5" />
                        )}
                        {n.kind === "direct" && (
                          <MessageSquare className="h-3.5 w-3.5 text-orange-600 shrink-0 mt-0.5" />
                        )}
                        <span className="break-words">{n.title}</span>
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {n.kind === "direct" && (
                          <span className="inline-flex items-center rounded-full border border-orange-200 bg-white px-1.5 py-0.5 font-mono-code text-[9px] font-bold uppercase text-orange-700">
                            Direct
                          </span>
                        )}
                        {n.pinned && (
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono-code text-[9px] font-bold uppercase text-amber-800">
                            Pinned
                          </span>
                        )}
                        {n.kind === "announcement" && (
                          <button
                            type="button"
                            disabled={pinningId === n.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleTogglePin(n.id, !n.pinned);
                            }}
                            title={n.pinned ? "Unpin announcement" : "Pin announcement to top"}
                            aria-label={n.pinned ? "Unpin announcement" : "Pin announcement to top"}
                            className={`h-6 w-6 inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer ${
                              n.pinned
                                ? "border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100"
                                : "border-[#dfd7cb] bg-white text-slate-500 hover:border-orange-300 hover:text-orange-700"
                            }`}
                          >
                            {n.pinned ? (
                              <PinOff className="h-3 w-3" />
                            ) : (
                              <Pin className="h-3 w-3" />
                            )}
                          </button>
                        )}
                        <span className="text-[10px] text-slate-400 whitespace-nowrap">
                          {formatPktShort(n.createdAt)}
                        </span>
                      </div>
                    </div>
                    {n.kind === "announcement" || n.kind === "direct" ? (
                      <RichAnnouncementBody
                        message={previewText}
                        fullMessage={n.body}
                        compact
                      />
                    ) : (
                      <p className="text-slate-600 leading-relaxed whitespace-pre-wrap break-words">
                        {previewText}
                      </p>
                    )}
                    {isLong && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (n.kind === "announcement") {
                            recordAnnouncementSeen(n.id);
                          }
                          setExpandedIds((prev) => ({
                            ...prev,
                            [n.id]: !prev[n.id],
                          }));
                        }}
                        className="text-[11px] font-bold text-orange-700 hover:underline cursor-pointer"
                      >
                        {isExpanded ? "Show less" : "Read more"}
                      </button>
                    )}
                    {(n.kind === "announcement" || n.kind === "direct") && n.authorName && (
                      <p className="pt-1 text-[11px] font-semibold text-slate-600">
                        By {n.authorName}
                      </p>
                    )}
                  </div>
                );
              })}
              <LoadMoreControls
                totalItems={items.length}
                visibleCount={visibleCount}
                step={8}
                onLoadMore={() => setVisibleCount((v) => v + 8)}
                onShowAll={() => setVisibleCount(items.length)}
              />
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
