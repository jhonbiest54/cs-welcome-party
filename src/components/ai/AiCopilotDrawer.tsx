"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import {
  AlertCircle,
  ExternalLink,
  Lock,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  detectAiGuardrailViolation,
  type AiViolationType,
} from "@/lib/ai/guardrails";
import type {
  AiActionLink,
  AiChatMessage,
  AiChatRequestBody,
  AiChatResponseBody,
} from "@/lib/ai/types";

export interface AiCopilotDrawerProps {
  roleScope: "cr_gr" | "admin";
  title: string;
  subtitle?: string;
  staffName?: string;
  staffRole?: "cr" | "gr" | "admin" | "super_admin";
  starterChips: string[];
  bottomOffsetClass?: string;
}

interface SecurityLockState {
  strikes: number;
  lockedUntil: number | null;
}

interface UiChatItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  variant?: "normal" | "warning" | "offtopic";
  badge?: string;
  provider?: string;
  actionLinks?: AiActionLink[];
}

const MAX_PROMPT_CHARS = 1200;
const MAX_HISTORY_TURNS = 8;
const VIEWPORT_MARGIN = 12;
const DRAG_THRESHOLD_PX = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;
const SNOOZE_IDLE_MS = 15_000;

function renderInlineFormatted(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (
      ((part.startsWith("**") && part.endsWith("**")) ||
        (part.startsWith("__") && part.endsWith("__"))) &&
      part.length > 4
    ) {
      return (
        <strong key={idx} className="font-semibold text-[#181410]">
          {part.slice(2, -2).replace(/\*/g, "")}
        </strong>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <strong key={idx} className="font-semibold text-[#181410]">
          {part.slice(1, -1).replace(/\*/g, "")}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-[#faf8f5] border border-[#e7dfd4] font-mono text-[11px] text-[#c2410c]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part.replace(/\*/g, "")}</span>;
  });
}

function cleanDisplayProse(raw: string): string {
  return raw
    .replace(/`?(crPassesEnabled|passesTab|isLocked|ownFeeStatus|remainingDuePkr|receiptIssueFlag)`?/g, (token) => {
      switch (token.replace(/`/g, "")) {
        case "crPassesEnabled":
        case "passesTab":
          return "Passes tab";
        case "isLocked":
          return "lock status";
        case "ownFeeStatus":
          return "own fee status";
        case "remainingDuePkr":
          return "remaining balance";
        case "receiptIssueFlag":
          return "receipt check alert";
        default:
          return "status";
      }
    })
    .replace(/`([a-z][a-zA-Z0-9_]+)`/g, (_m, inner: string) =>
      inner.replace(/_/g, " ")
    );
}

function renderFormattedAiContent(content: string) {
  const lines = cleanDisplayProse(content).split(/\r?\n/);
  return (
    <div className="space-y-1.5">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1" />;
        }

        if (/^[-*_]{3,}$/.test(line)) {
          return <hr key={idx} className="my-1.5 border-[#efe7dc]" />;
        }

        const headingMatch = line.match(/^#{1,6}\s+(.+)$/);
        if (headingMatch?.[1]) {
          return (
            <p
              key={idx}
              className="text-[13px] font-bold text-[#181410] pt-1 leading-snug"
            >
              {renderInlineFormatted(headingMatch[1].replace(/^#+\s*/, ""))}
            </p>
          );
        }

        const bulletMatch = line.match(/^(?:[-*•])\s+(.+)$/);
        if (bulletMatch?.[1]) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span
                aria-hidden="true"
                className="mt-[7px] w-1.5 h-1.5 rounded-full bg-[#FF6B00] shrink-0"
              />
              <span className="flex-1">{renderInlineFormatted(bulletMatch[1])}</span>
            </div>
          );
        }

        const numMatch = line.match(/^(\d+\.)\s+(.+)$/);
        if (numMatch?.[1] && numMatch?.[2]) {
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-0.5">
              <span className="font-semibold text-[#c2410c] shrink-0">
                {numMatch[1]}
              </span>
              <span className="flex-1">{renderInlineFormatted(numMatch[2])}</span>
            </div>
          );
        }

        return (
          <p key={idx} className="leading-relaxed">
            {renderInlineFormatted(line)}
          </p>
        );
      })}
    </div>
  );
}

function getLockStorageKey(roleScope: "cr_gr" | "admin"): string {
  return `awkum_ai_lock_v1_${roleScope}`;
}

function readLockState(roleScope: "cr_gr" | "admin"): SecurityLockState {
  if (typeof window === "undefined") return { strikes: 0, lockedUntil: null };
  try {
    const raw = window.localStorage.getItem(getLockStorageKey(roleScope));
    if (!raw) return { strikes: 0, lockedUntil: null };
    const parsed = JSON.parse(raw) as Partial<SecurityLockState>;
    const lockedUntil =
      typeof parsed.lockedUntil === "number" ? parsed.lockedUntil : null;
    if (lockedUntil && Date.now() >= lockedUntil) {
      const reset: SecurityLockState = { strikes: 0, lockedUntil: null };
      window.localStorage.setItem(
        getLockStorageKey(roleScope),
        JSON.stringify(reset)
      );
      return reset;
    }
    return {
      strikes: typeof parsed.strikes === "number" ? parsed.strikes : 0,
      lockedUntil,
    };
  } catch {
    return { strikes: 0, lockedUntil: null };
  }
}

function writeLockState(
  roleScope: "cr_gr" | "admin",
  state: SecurityLockState
) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      getLockStorageKey(roleScope),
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage quota errors
  }
}

function releaseSafeBodyOverflowIfUnmodal() {
  if (typeof document === "undefined") return;
  if (!document.querySelector('[role="dialog"][aria-modal="true"]')) {
    if (document.body.style.overflow === "hidden") {
      document.body.style.overflow = "";
    }
    if (document.documentElement.style.overflow === "hidden") {
      document.documentElement.style.overflow = "";
    }
  }
}

function formatCountdown(msRemaining: number): string {
  const totalSecs = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSecs / 60);
  const secs = String(totalSecs % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function isSecurityStrikeViolation(type: AiViolationType): boolean {
  return type !== "OFF_TOPIC";
}

export function AiCopilotDrawer({
  roleScope,
  title,
  subtitle = "AWKUM CS Welcome & Farewell Party",
  staffName,
  staffRole,
  starterChips,
  bottomOffsetClass = "bottom-5 right-4 sm:bottom-6 sm:right-6",
}: AiCopilotDrawerProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [panelVisible, setPanelVisible] = useState(false);
  const [messages, setMessages] = useState<UiChatItem[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [streamedChars, setStreamedChars] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Draggable trigger coordinates (null = default CSS bottom/right anchor)
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(
    null
  );
  const [isDragging, setIsDragging] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [isSleepy, setIsSleepy] = useState(false);
  const [isPoked, setIsPoked] = useState(false);
  const [botMood, setBotMood] = useState<"happy" | "friendly" | "concerned">(
    "friendly"
  );
  const [botFirstName, setBotFirstName] = useState<string>("");
  const [ambientEnv, setAmbientEnv] = useState<{
    env: "sunny" | "hot" | "rainy" | "chilly" | "night" | "mild";
    label: string;
    icon: string;
    tempC?: number;
  }>(() => {
    const now = new Date();
    const pktHour = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Karachi",
        hour: "numeric",
        hour12: false,
      }).format(now)
    );
    const pktMonth = Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Karachi",
        month: "numeric",
      }).format(now)
    );
    const isWinterMonth = pktMonth === 11 || pktMonth === 12 || pktMonth === 1 || pktMonth === 2;
    const isNightHour = pktHour >= 20 || pktHour < 6;
    if (isNightHour && isWinterMonth) {
      return { env: "chilly", label: "Cozy Night", icon: "❄️" };
    }
    if (isNightHour) {
      return { env: "night", label: "Night", icon: "🌙" };
    }
    if (isWinterMonth) {
      return { env: "chilly", label: "Cool Day", icon: "❄️" };
    }
    if (pktHour >= 5 && pktHour < 12) return { env: "sunny", label: "Morning", icon: "☀️" };
    if (pktHour >= 12 && pktHour < 17) return { env: "sunny", label: "Afternoon", icon: "☀️" };
    return { env: "mild", label: "Evening", icon: "🌤️" };
  });
  const [nudgeQuotes, setNudgeQuotes] = useState<
    Array<{ label: string; prompt: string }>
  >([]);
  const [nudgeIndex, setNudgeIndex] = useState(0);
  const recentNudgeHistoryRef = useRef<number[]>([]);
  const [pupilOffset, setPupilOffset] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });

  // User-resizable desktop panel dimensions (null = default responsive size)
  const [panelSize, setPanelSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const resizeMetaRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
  }>({ active: false, startX: 0, startY: 0, startW: 380, startH: 520 });

  // 3-strike lockout countdown state
  const [lockState, setLockState] = useState<SecurityLockState>({
    strikes: 0,
    lockedUntil: null,
  });
  const [lockRemainingMs, setLockRemainingMs] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const headerBotRef = useRef<HTMLDivElement | null>(null);
  const lastActivityRef = useRef<number>(Date.now());

  const dragMetaRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    originLeft: 0,
    originTop: 0,
  });

  const abortActiveRequest = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  // Load persisted lockout state on mount
  useEffect(() => {
    const current = readLockState(roleScope);
    setLockState(current);
    if (current.lockedUntil && current.lockedUntil > Date.now()) {
      setLockRemainingMs(current.lockedUntil - Date.now());
    }
  }, [roleScope]);

  // Countdown tick when locked out
  useEffect(() => {
    if (!lockState.lockedUntil || lockState.lockedUntil <= Date.now()) {
      setLockRemainingMs(0);
      return;
    }
    const tick = () => {
      const remaining = (lockState.lockedUntil ?? 0) - Date.now();
      if (remaining <= 0) {
        const cleared: SecurityLockState = { strikes: 0, lockedUntil: null };
        writeLockState(roleScope, cleared);
        setLockState(cleared);
        setLockRemainingMs(0);
      } else {
        setLockRemainingMs(remaining);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [lockState.lockedUntil, roleScope]);

  const isLockedOut = Boolean(lockState.lockedUntil && lockRemainingMs > 0);

  // Scroll chat to bottom when messages, streaming progress, or loading state changes
  useEffect(() => {
    if (!open) return;
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [open, messages, sending, streamedChars]);

  // Progressive live typing reveal for the newest assistant message
  useEffect(() => {
    if (!streamingMsgId) return;
    const targetMsg = messages.find((m) => m.id === streamingMsgId);
    if (!targetMsg) {
      setStreamingMsgId(null);
      return;
    }

    const totalLen = targetMsg.content.length;
    if (streamedChars >= totalLen) {
      setStreamingMsgId(null);
      return;
    }

    const stepSize = totalLen > 450 ? 5 : totalLen > 200 ? 4 : 3;
    const timer = window.setTimeout(() => {
      setStreamedChars((prev) => Math.min(totalLen, prev + stepSize));
    }, 22);

    return () => window.clearTimeout(timer);
  }, [streamingMsgId, streamedChars, messages]);

  // Cleanup active requests and ensure no stray overflow lock remains on close/unmount
  useEffect(() => {
    if (!open) {
      abortActiveRequest();
      releaseSafeBodyOverflowIfUnmodal();
    }
  }, [open, abortActiveRequest]);

  useEffect(() => {
    return () => {
      abortActiveRequest();
      releaseSafeBodyOverflowIfUnmodal();
    };
  }, [abortActiveRequest]);

  // Fetch data-driven floating bot nudges (respecting Super Admin ON/OFF toggle)
  useEffect(() => {
    let cancelled = false;
    let lastFetchAt = 0;

    const loadNudges = (force = false) => {
      const now = Date.now();
      if (!force && now - lastFetchAt < 12_000) return;
      lastFetchAt = now;
      fetch("/api/ai/chat-meta", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              ok?: boolean;
              nudgesEnabled?: boolean;
              firstName?: string;
              mood?: "happy" | "friendly" | "concerned";
              nudgeQuotes?: Array<{ label: string; prompt: string }>;
            } | null
          ) => {
            if (cancelled || !data?.ok) return;
            if (typeof data.firstName === "string") {
              setBotFirstName(data.firstName);
            }
            if (
              data.mood === "happy" ||
              data.mood === "friendly" ||
              data.mood === "concerned"
            ) {
              setBotMood(data.mood);
            }
            if (data.nudgesEnabled && Array.isArray(data.nudgeQuotes)) {
              const copy = [...data.nudgeQuotes];
              for (let i = copy.length - 1; i > 0; i -= 1) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = copy[i];
                copy[i] = copy[j]!;
                copy[j] = tmp!;
              }
              setNudgeQuotes(copy);
              setNudgeIndex(0);
              recentNudgeHistoryRef.current = copy.length > 0 ? [0] : [];
            } else {
              setNudgeQuotes([]);
            }
          }
        )
        .catch(() => undefined);
    };

    loadNudges(true);
    const onFocus = () => loadNudges(false);
    const onNudgesUpdated = () => loadNudges(true);
    window.addEventListener("focus", onFocus);
    window.addEventListener("awkum:nudges-updated", onNudgesUpdated);

    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("awkum:nudges-updated", onNudgesUpdated);
    };
  }, [roleScope]);

  // Non-repeating shuffled nudge rotation every 5.5s
  useEffect(() => {
    if (open || isSleepy || nudgeQuotes.length <= 1) return;
    const id = window.setInterval(() => {
      setNudgeIndex((prev) => {
        if (nudgeQuotes.length <= 1) return 0;
        const recent = recentNudgeHistoryRef.current;
        const unseen = Array.from({ length: nudgeQuotes.length }, (_, i) => i).filter(
          (i) => !recent.includes(i)
        );
        const candidates =
          unseen.length > 0
            ? unseen
            : Array.from({ length: nudgeQuotes.length }, (_, i) => i).filter(
                (i) => i !== prev
              );
        const next =
          candidates[Math.floor(Math.random() * candidates.length)] ??
          (prev + 1) % nudgeQuotes.length;
        recentNudgeHistoryRef.current =
          unseen.length > 0 ? [...recent, next] : [prev, next];
        return next;
      });
    }, 5500);
    return () => window.clearInterval(id);
  }, [open, isSleepy, nudgeQuotes.length]);

  // Adapt subtle time-of-day & local/campus weather ambient mood (respects permissions, never prompts)
  useEffect(() => {
    let active = true;
    const getTimeSlot = () => {
      const pktHour = Number(
        new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Karachi",
          hour: "numeric",
          hour12: false,
        }).format(new Date())
      );
      if (pktHour >= 5 && pktHour < 12) return "Morning";
      if (pktHour >= 12 && pktHour < 17) return "Afternoon";
      if (pktHour >= 17 && pktHour < 20) return "Evening";
      return "Night";
    };

    const applyAmbientFromWeather = (tempC?: number, weatherCode?: number) => {
      if (!active || typeof tempC !== "number") return;
      const slot = getTimeSlot();
      const isNight = slot === "Night";
      const isRainy = typeof weatherCode === "number" && weatherCode >= 51;
      const isCold = tempC <= 15;
      const isHot = !isNight && !isRainy && tempC >= 31;
      const isWarmSun =
        !isNight &&
        !isRainy &&
        !isCold &&
        !isHot &&
        tempC >= 20 &&
        (weatherCode === undefined || weatherCode <= 3);

      const env: "sunny" | "hot" | "rainy" | "chilly" | "night" | "mild" = isRainy
        ? "rainy"
        : isNight
          ? isCold
            ? "chilly"
            : "night"
          : isCold
            ? "chilly"
            : isHot
              ? "hot"
              : isWarmSun
                ? "sunny"
                : "mild";

      const weatherWord = isRainy
        ? "Rainy"
        : isCold
          ? isNight
            ? "Cozy Night"
            : "Chilly"
          : isHot
            ? "Hot"
            : isWarmSun
              ? "Sunny"
              : slot;
      const icon = isRainy
        ? "🌧️"
        : isCold
          ? "❄️"
          : isNight
            ? "🌙"
            : isHot
              ? "🔥"
              : isWarmSun
                ? "☀️"
                : "🌤️";
      const label = `${weatherWord} · ${Math.round(tempC)}°C`;
      setAmbientEnv({ env, label, icon, tempC });
    };

    const cacheKey = "awkum_bot_ambient_v1";
    try {
      const raw = window.sessionStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          at?: number;
          tempC?: number;
          weatherCode?: number;
        };
        if (parsed.at && Date.now() - parsed.at < 20 * 60_000) {
          applyAmbientFromWeather(parsed.tempC, parsed.weatherCode);
          return () => {
            active = false;
          };
        }
      }
    } catch {
      // ignore storage errors
    }

    const fetchWeather = async (lat: number, lon: number) => {
      try {
        const res = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`,
          { signal: AbortSignal.timeout(2500) }
        );
        if (!res.ok) return;
        const json = (await res.json().catch(() => null)) as {
          current?: { temperature_2m?: number; weather_code?: number };
        } | null;
        const tempC = json?.current?.temperature_2m;
        const weatherCode = json?.current?.weather_code;
        if (typeof tempC === "number") {
          try {
            window.sessionStorage.setItem(
              cacheKey,
              JSON.stringify({ at: Date.now(), tempC, weatherCode })
            );
          } catch {
            // ignore
          }
          applyAmbientFromWeather(tempC, weatherCode);
        }
      } catch {
        // clean time-based fallback already set
      }
    };

    const resolveAndFetch = async () => {
      try {
        if (
          typeof navigator !== "undefined" &&
          "permissions" in navigator &&
          navigator.geolocation
        ) {
          const perm = await navigator.permissions.query({ name: "geolocation" });
          if (perm.state === "granted") {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                void fetchWeather(pos.coords.latitude, pos.coords.longitude);
              },
              () => {
                void fetchWeather(34.1989, 72.0404);
              },
              { timeout: 2000, maximumAge: 600_000 }
            );
            return;
          }
        }
      } catch {
        // ignore permissions API errors
      }
      void fetchWeather(34.1989, 72.0404);
    };

    void resolveAndFetch();
    return () => {
      active = false;
    };
  }, []);

  // Subtle natural eye blink while trigger or header avatar is visible
  useEffect(() => {
    let blinkTimeout: number | undefined;
    let unblinkTimeout: number | undefined;

    const scheduleBlink = () => {
      blinkTimeout = window.setTimeout(() => {
        setIsBlinking(true);
        unblinkTimeout = window.setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, 120);
      }, 2200 + Math.random() * 3200);
    };
    scheduleBlink();

    return () => {
      if (blinkTimeout) window.clearTimeout(blinkTimeout);
      if (unblinkTimeout) window.clearTimeout(unblinkTimeout);
    };
  }, []);

  // Tap + Pointer direction eye tracking ONLY on floating closed bot (disabled inside open chat)
  useEffect(() => {
    if (open) {
      setIsSleepy(false);
      setPupilOffset({ x: 0, y: 0 });
      return;
    }
    let rafId = 0;

    const updatePupils = (clientX: number, clientY: number) => {
      const targetEl = triggerRef.current;
      if (!targetEl) return;
      const rect = targetEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const angle = Math.atan2(dy, dx);
      const maxDist = 2.6;
      const dist = Math.min(maxDist, Math.hypot(dx, dy) / 28);
      setPupilOffset({
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist,
      });
    };

    const handlePointerTrack = (clientX: number, clientY: number) => {
      lastActivityRef.current = Date.now();
      setIsSleepy(false);
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() =>
        updatePupils(clientX, clientY)
      );
    };

    const onPointerMove = (e: PointerEvent) => {
      handlePointerTrack(e.clientX, e.clientY);
    };

    const onPointerDown = (e: PointerEvent) => {
      handlePointerTrack(e.clientX, e.clientY);
    };

    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0] ?? e.changedTouches[0];
      if (t) {
        handlePointerTrack(t.clientX, t.clientY);
      } else {
        lastActivityRef.current = Date.now();
        setIsSleepy(false);
      }
    };

    const onWakeOnly = () => {
      lastActivityRef.current = Date.now();
      setIsSleepy(false);
    };

    const snoozeInterval = window.setInterval(() => {
      if (open) {
        setIsSleepy(false);
        return;
      }
      if (
        !dragMetaRef.current.active &&
        !sending &&
        Date.now() - lastActivityRef.current > SNOOZE_IDLE_MS
      ) {
        setIsSleepy(true);
      }
    }, 1000);

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("touchstart", onTouch, { passive: true });
    window.addEventListener("touchmove", onTouch, { passive: true });
    window.addEventListener("scroll", onWakeOnly, { passive: true });
    window.addEventListener("keydown", onWakeOnly, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("touchstart", onTouch);
      window.removeEventListener("touchmove", onTouch);
      window.removeEventListener("scroll", onWakeOnly);
      window.removeEventListener("keydown", onWakeOnly);
      window.clearInterval(snoozeInterval);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [open, sending]);

  const clampPosition = useCallback((left: number, top: number) => {
    const btnSize = triggerRef.current?.offsetWidth || 48;
    const maxLeft = Math.max(
      VIEWPORT_MARGIN,
      window.innerWidth - btnSize - VIEWPORT_MARGIN
    );
    const maxTop = Math.max(
      VIEWPORT_MARGIN,
      window.innerHeight - btnSize - VIEWPORT_MARGIN
    );
    return {
      left: Math.min(Math.max(left, VIEWPORT_MARGIN), maxLeft),
      top: Math.min(Math.max(top, VIEWPORT_MARGIN), maxTop),
    };
  }, []);

  // Re-clamp dragged trigger on viewport resize
  useEffect(() => {
    if (!dragPos) return;
    const handleResize = () => {
      setDragPos((prev) => (prev ? clampPosition(prev.left, prev.top) : prev));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [dragPos, clampPosition]);

  // Open without focusing the input so mobile keyboard does not pop up automatically
  const handleOpen = useCallback(() => {
    lastActivityRef.current = Date.now();
    setIsSleepy(false);
    setIsPoked(true);
    window.setTimeout(() => setIsPoked(false), 220);
    setOpen(true);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        setPanelVisible(true);
      });
    });
  }, []);

  useEffect(() => {
    const onExternalOpen = () => handleOpen();
    window.addEventListener("awkum:open-ai-copilot", onExternalOpen);
    return () =>
      window.removeEventListener("awkum:open-ai-copilot", onExternalOpen);
  }, [handleOpen]);

  const handleClose = useCallback(() => {
    abortActiveRequest();
    setSending(false);
    setPanelVisible(false);
    window.setTimeout(() => {
      setOpen(false);
      releaseSafeBodyOverflowIfUnmodal();
    }, 180);
  }, [abortActiveRequest]);

  const handleActionLinkClick = useCallback(
    (href: string) => {
      if (href.startsWith("/cr?tab=") && typeof window !== "undefined") {
        const query = href.split("?")[1] ?? "";
        const params = new URLSearchParams(query);
        const tab = params.get("tab");
        if (
          window.location.pathname === "/cr" &&
          (tab === "collect" || tab === "transfer" || tab === "passes")
        ) {
          window.dispatchEvent(
            new CustomEvent("awkum:cr-tab", { detail: { tab } })
          );
          router.replace(href, { scroll: false });
          handleClose();
          return;
        }
      }
      handleClose();
      router.push(href);
    },
    [handleClose, router]
  );

  // Escape key closes drawer cleanly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleClose]);

  // Unified mouse + touch dragging listeners for trigger button
  useEffect(() => {
    const onMove = (clientX: number, clientY: number) => {
      const meta = dragMetaRef.current;
      if (!meta.active) return;
      const dx = clientX - meta.startX;
      const dy = clientY - meta.startY;
      if (
        Math.abs(dx) > DRAG_THRESHOLD_PX ||
        Math.abs(dy) > DRAG_THRESHOLD_PX
      ) {
        meta.moved = true;
      }
      if (meta.moved) {
        setDragPos(clampPosition(meta.originLeft + dx, meta.originTop + dy));
      }
    };

    const onEnd = () => {
      const meta = dragMetaRef.current;
      if (!meta.active) return;
      const wasMoved = meta.moved;
      meta.active = false;
      meta.moved = false;
      setIsDragging(false);
      if (!wasMoved) {
        handleOpen();
      }
    };

    const handleMouseMove = (e: MouseEvent) => onMove(e.clientX, e.clientY);
    const handleTouchMove = (e: TouchEvent) => {
      if (!dragMetaRef.current.active) return;
      const t = e.touches[0];
      if (t) onMove(t.clientX, t.clientY);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", onEnd);
    window.addEventListener("touchmove", handleTouchMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", onEnd);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [clampPosition, handleOpen]);

  // Panel top-left corner resize drag listeners (desktop)
  useEffect(() => {
    const handleResizeMove = (e: MouseEvent) => {
      const meta = resizeMetaRef.current;
      if (!meta.active) return;
      const dx = meta.startX - e.clientX;
      const dy = meta.startY - e.clientY;
      const maxW = Math.min(600, window.innerWidth - 24);
      const maxH = Math.min(760, window.innerHeight - 32);
      setPanelSize({
        width: Math.min(maxW, Math.max(320, meta.startW + dx)),
        height: Math.min(maxH, Math.max(380, meta.startH + dy)),
      });
    };

    const handleResizeUp = () => {
      resizeMetaRef.current.active = false;
    };

    window.addEventListener("mousemove", handleResizeMove);
    window.addEventListener("mouseup", handleResizeUp);
    return () => {
      window.removeEventListener("mousemove", handleResizeMove);
      window.removeEventListener("mouseup", handleResizeUp);
    };
  }, []);

  const handleResizeMouseDown = (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = panelRef.current?.getBoundingClientRect();
    resizeMetaRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startW: rect?.width ?? 380,
      startH: rect?.height ?? 520,
    };
  };

  const startDrag = (clientX: number, clientY: number) => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragMetaRef.current = {
      active: true,
      moved: false,
      startX: clientX,
      startY: clientY,
      originLeft: rect.left,
      originTop: rect.top,
    };
    setIsDragging(true);
  };

  const handleMouseDown = (e: ReactMouseEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    startDrag(e.clientX, e.clientY);
  };

  const handleTouchStart = (e: ReactTouchEvent<HTMLButtonElement>) => {
    const t = e.touches[0];
    if (!t) return;
    startDrag(t.clientX, t.clientY);
  };

  const registerStrike = useCallback(
    (): { strikes: number; lockedUntil: number | null } => {
      const current = readLockState(roleScope);
      const nextStrikes = current.strikes + 1;
      const lockedUntil =
        nextStrikes >= 3 ? Date.now() + LOCKOUT_DURATION_MS : null;
      const nextState: SecurityLockState = { strikes: nextStrikes, lockedUntil };
      writeLockState(roleScope, nextState);
      setLockState(nextState);
      if (lockedUntil) {
        setLockRemainingMs(LOCKOUT_DURATION_MS);
      }
      return { strikes: nextStrikes, lockedUntil };
    },
    [roleScope]
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim().slice(0, MAX_PROMPT_CHARS);
      if (!trimmed || sending || isLockedOut) return;

      const userItem: UiChatItem = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: "user",
        content: trimmed,
      };

      const violation = detectAiGuardrailViolation(trimmed);
      if (violation) {
        setInput("");
        setErrorMsg(null);
        if (isSecurityStrikeViolation(violation.type)) {
          const penalty = registerStrike();
          setMessages((prev) => [
            ...prev,
            userItem,
            {
              id: `w_${Date.now()}`,
              role: "assistant",
              variant: "warning",
              badge: penalty.lockedUntil ? "Chat Paused" : "Portal Guidelines",
              content: penalty.lockedUntil
                ? `${violation.userMessage} Please wait 5 minutes before sending more messages.`
                : violation.userMessage,
            },
          ]);
        } else {
          setMessages((prev) => [
            ...prev,
            userItem,
            {
              id: `o_${Date.now()}`,
              role: "assistant",
              variant: "offtopic",
              badge: "Portal Help Only",
              content: violation.userMessage,
            },
          ]);
        }
        return;
      }

      abortActiveRequest();
      const controller = new AbortController();
      abortRef.current = controller;

      const priorHistory: AiChatMessage[] = messages
        .filter((m) => m.variant !== "warning" && m.variant !== "offtopic")
        .slice(-MAX_HISTORY_TURNS)
        .map((m) => ({
          role: m.role,
          content: m.content.trim().slice(0, MAX_PROMPT_CHARS),
        }))
        .filter((m) => m.content.length > 0);

      setMessages((prev) => [...prev, userItem]);
      setInput("");
      setErrorMsg(null);
      setSending(true);

      try {
        const payload: AiChatRequestBody = {
          message: trimmed,
          history: priorHistory,
          language: "en",
        };

        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        const data = (await res.json().catch(() => null)) as
          | (AiChatResponseBody & { error?: string })
          | { error?: string }
          | null;

        if (controller.signal.aborted) return;

        if (!res.ok || !data || !("ok" in data) || !data.ok) {
          setMessages((prev) => prev.filter((m) => m.id !== userItem.id));
          setInput(trimmed);
          if (res.status === 429) {
            setErrorMsg(
              data?.error ||
                "Too many questions right now. Please wait a minute and try again."
            );
          } else if (res.status === 503) {
            setErrorMsg(
              data?.error ||
                "Assistant is temporarily busy. Please try again shortly."
            );
          } else {
            setErrorMsg(
              data?.error ||
                "Unable to get a response right now. Please try again."
            );
          }
          return;
        }

        if (data.blocked) {
          const isOffTopic = data.violationType === "OFF_TOPIC";
          if (!isOffTopic) {
            registerStrike();
          }
          setMessages((prev) => [
            ...prev,
            {
              id: `b_${Date.now()}`,
              role: "assistant",
              variant: isOffTopic ? "offtopic" : "warning",
              badge: isOffTopic ? "Portal Help Only" : "Portal Guidelines",
              content: data.reply,
            },
          ]);
          return;
        }

        const newMsgId = `a_${Date.now()}`;
        setMessages((prev) => [
          ...prev,
          {
            id: newMsgId,
            role: "assistant",
            variant: "normal",
            content: data.reply,
            provider: data.provider,
            actionLinks: data.actionLinks,
          },
        ]);
        setStreamedChars(0);
        setStreamingMsgId(newMsgId);
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setErrorMsg(
          "Network error reaching the assistant. Please check your connection."
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setSending(false);
        }
      }
    },
    [abortActiveRequest, isLockedOut, messages, registerStrike, sending]
  );

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  function handleClearConversation() {
    abortActiveRequest();
    setSending(false);
    setStreamingMsgId(null);
    setStreamedChars(0);
    setMessages([]);
    setErrorMsg(null);
  }

  const greetingName = staffName?.trim() || "there";
  const roleWord =
    staffRole === "gr"
      ? "GR"
      : staffRole === "cr"
        ? "CR"
        : roleScope === "admin"
          ? "Admin"
          : "CR/GR";

  const envClass = `cb-env-${ambientEnv.env}`;
  const isFloatingSleepy = !open && isSleepy && !isDragging;
  const moodClass = isFloatingSleepy
    ? "cb-sleepy"
    : isLockedOut || Boolean(errorMsg)
      ? "cb-concerned"
      : sending
        ? "cb-thinking"
        : streamingMsgId !== null
          ? "cb-talking"
          : isPoked
            ? "cb-happy"
            : `cb-${botMood}`;

  if (!open) {
    const positionStyle = dragPos
      ? { left: `${dragPos.left}px`, top: `${dragPos.top}px` }
      : undefined;
    const flipPillRight = Boolean(dragPos && dragPos.left < 190);
    const activeNudge =
      !isSleepy && !isDragging && nudgeQuotes.length > 0
        ? nudgeQuotes[nudgeIndex % nudgeQuotes.length]
        : null;

    return (
      <div
        className={`fixed z-40 ${dragPos ? "" : bottomOffsetClass} ${
          isDragging ? "" : "cb-float"
        }`}
        style={positionStyle}
      >
        {/* Clickable Data-Driven Nudge Bubble (upper on both mobile & desktop, no dismiss X) */}
        {activeNudge && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpen();
              void sendMessage(activeNudge.prompt);
            }}
            title="Tap to ask your AI Assistant"
            className={`absolute -top-9 max-w-[min(220px,calc(100vw-2rem))] sm:max-w-[235px] truncate rounded-xl bg-white/95 hover:bg-[#fff7ed] backdrop-blur-xs border border-orange-300 hover:border-[#FF6B00] px-2.5 py-1 text-[10px] sm:text-[10.5px] font-bold text-[#1e1b18] hover:text-[#c2410c] shadow-sm transition-colors cursor-pointer ${
              flipPillRight ? "left-0" : "right-0"
            }`}
          >
            {activeNudge.label}
          </button>
        )}

        <button
          ref={triggerRef}
          type="button"
          onMouseDown={handleMouseDown}
          onTouchStart={handleTouchStart}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              handleOpen();
            }
          }}
          aria-label={`Open ${title} (drag to reposition)`}
          title="Drag to move · Tap to open"
          style={{ touchAction: "none" }}
          className={`group relative w-12 h-12 sm:w-13 sm:h-13 rounded-full select-none flex items-center justify-center transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6B00] focus-visible:ring-offset-2 ${
            isDragging
              ? "cursor-grabbing scale-105"
              : "cursor-grab hover:scale-105 active:scale-95"
          } ${isPoked ? "scale-90" : ""} ${moodClass} ${envClass}`}
        >
          {/* Grounded 3D drop shadow */}
          <span
            aria-hidden="true"
            className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-8 sm:w-9 h-2.5 rounded-full bg-black/25 blur-[4px] pointer-events-none"
          />

          {/* 3D AWKUM Orange Bot Body */}
          <span
            aria-hidden="true"
            className="cb-bot-3d relative w-full h-full flex flex-col items-center justify-center overflow-hidden"
          >
            {/* Atmospheric Glass / Frost Cracks / Night Stars / Rain Overlay */}
            <svg
              viewBox="0 0 48 48"
              className="pointer-events-none absolute inset-0 w-full h-full"
              aria-hidden="true"
            >
              {ambientEnv.env === "chilly" && (
                <g stroke="rgba(224,242,254,0.85)" strokeWidth="1" fill="none" strokeLinecap="round">
                  <path d="M5 14 L12 18 L9 24 M12 18 L17 16" />
                  <path d="M43 16 L36 20 L39 26 M36 20 L31 19" />
                  <path d="M14 42 L18 36 L23 39" strokeOpacity="0.65" />
                  <path d="M34 6 L29 11 L33 14" strokeOpacity="0.7" />
                </g>
              )}
              {ambientEnv.env === "night" && (
                <g fill="rgba(255,255,255,0.85)">
                  <circle cx="11" cy="10" r="1.1" />
                  <circle cx="37" cy="9" r="0.9" />
                  <circle cx="40" cy="18" r="0.7" fillOpacity="0.7" />
                  <circle cx="9" cy="21" r="0.7" fillOpacity="0.65" />
                </g>
              )}
              {ambientEnv.env === "rainy" && (
                <g stroke="rgba(224,242,254,0.75)" strokeWidth="1.2" strokeLinecap="round">
                  <line x1="11" y1="8" x2="9" y2="14" />
                  <line x1="38" y1="9" x2="36" y2="15" />
                  <line x1="13" y1="33" x2="11" y2="39" />
                  <line x1="37" y1="31" x2="35" y2="37" />
                </g>
              )}
            </svg>

            {/* Tracking / Blinking / Closed Sleeping Eyes */}
            <span className="cb-eyes mt-0.5">
              {[0, 1].map((idx) => (
                <span
                  key={idx}
                  className={`cb-eye w-3.5 h-3.5 rounded-full border border-[#1e1b18] flex items-center justify-center overflow-hidden transition-all duration-150 ${
                    isBlinking && !isSleepy ? "scale-y-[0.1]" : ""
                  }`}
                >
                  <span
                    className="cb-pupil w-1.5 h-1.5 rounded-full relative transition-transform duration-75"
                    style={{
                      transform: isSleepy
                        ? undefined
                        : `translate3d(${pupilOffset.x}px, ${pupilOffset.y}px, 0)`,
                    }}
                  >
                    <span className="cb-glint" />
                  </span>
                </span>
              ))}
            </span>

            {/* Soft Living Cheeks + Subtle Gentle Smile */}
            <div className="relative flex items-center justify-center mt-1">
              <span className="cb-cheek -left-3 top-0 absolute w-1.5 h-1 rounded-full pointer-events-none" />
              <span className="cb-mouth pointer-events-none" />
              <span className="cb-cheek -right-3 top-0 absolute w-1.5 h-1 rounded-full pointer-events-none" />
            </div>
          </span>

          {/* Snooze Bubble ("zzz…") when idle */}
          {isSleepy && !isDragging && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-white text-[#FF6B00] border border-[#FF6B00] px-2 py-0.5 text-[10px] font-bold shadow-sm animate-pulse"
            >
              zzz…
            </span>
          )}

          {/* Compact Hover Tooltip (Desktop when no nudge active) */}
          {!isSleepy && (!activeNudge || nudgeQuotes.length === 0) && (
            <span className="hidden sm:inline-flex items-center gap-1 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute -top-8 right-0 whitespace-nowrap rounded-lg bg-white text-[#1e1b18] border border-[#FF6B00] px-2 py-0.5 text-[10px] font-bold shadow-sm">
              <Sparkles className="w-2.5 h-2.5 text-[#FF6B00]" />
              {botFirstName ? `Hi ${botFirstName}! (${ambientEnv.label})` : title}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={title}
      onWheel={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      style={{
        transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
        ...(panelSize
          ? {
              width: `${panelSize.width}px`,
              height: `${panelSize.height}px`,
            }
          : {}),
      }}
      className={`fixed bottom-2 right-2 left-2 sm:left-auto sm:bottom-6 sm:right-6 z-50 w-auto sm:w-[390px] h-[min(540px,calc(100dvh-1.25rem))] sm:max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-1.25rem)] flex flex-col bg-[#fffdf9] border border-[#e2d7c7] rounded-3xl shadow-[0_22px_54px_rgba(24,20,16,0.18)] overflow-hidden overscroll-contain transition-all duration-200 origin-bottom-right ${
        panelVisible
          ? "opacity-100 translate-y-0 scale-100"
          : "opacity-0 translate-y-4 scale-95 pointer-events-none"
      }`}
    >
      {/* Top-Left Resize Handle (Desktop) */}
      <button
        type="button"
        onMouseDown={handleResizeMouseDown}
        aria-label="Resize chat window"
        title="Drag to resize"
        className="hidden sm:flex absolute top-0 left-0 z-20 w-4 h-4 items-center justify-center cursor-nwse-resize text-white/70 hover:text-white"
      >
        <span className="w-2 h-2 border-t-2 border-l-2 border-current rounded-tl-[2px]" />
      </button>

      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 bg-gradient-to-r from-[#FF6B00] via-[#f97316] to-[#ea580c] text-white shrink-0 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Matching 3D Header Bot Icon (same weather atmosphere, mood & cheeks; eye tracking disabled inside open chat) */}
          <div
            ref={headerBotRef}
            className={`cb-header-bot-3d relative w-10 h-10 flex flex-col items-center justify-center shrink-0 overflow-hidden transition-[border-radius,box-shadow] duration-300 ${moodClass} ${envClass}`}
          >
            <svg
              viewBox="0 0 48 48"
              className="pointer-events-none absolute inset-0 w-full h-full"
              aria-hidden="true"
            >
              {ambientEnv.env === "chilly" && (
                <g stroke="rgba(224,242,254,0.85)" strokeWidth="1" fill="none" strokeLinecap="round">
                  <path d="M5 14 L12 18 L9 24 M12 18 L17 16" />
                  <path d="M43 16 L36 20 L39 26 M36 20 L31 19" />
                  <path d="M34 6 L29 11 L33 14" strokeOpacity="0.7" />
                </g>
              )}
              {ambientEnv.env === "night" && (
                <g fill="rgba(255,255,255,0.85)">
                  <circle cx="11" cy="10" r="1.1" />
                  <circle cx="37" cy="9" r="0.9" />
                  <circle cx="40" cy="18" r="0.7" fillOpacity="0.7" />
                </g>
              )}
              {ambientEnv.env === "rainy" && (
                <g stroke="rgba(224,242,254,0.75)" strokeWidth="1.2" strokeLinecap="round">
                  <line x1="11" y1="8" x2="9" y2="14" />
                  <line x1="38" y1="9" x2="36" y2="15" />
                </g>
              )}
            </svg>
            <span className="cb-eyes !gap-1.5 mt-0.5">
              {[0, 1].map((idx) => (
                <span
                  key={idx}
                  className={`cb-eye w-3 h-3 rounded-full border border-[#1e1b18]/85 flex items-center justify-center overflow-hidden transition-all duration-150 ${
                    isBlinking ? "scale-y-[0.1]" : ""
                  }`}
                >
                  <span className="cb-pupil w-1.5 h-1.5 rounded-full relative">
                    <span className="cb-glint" />
                  </span>
                </span>
              ))}
            </span>
            <div className="relative flex items-center justify-center mt-0.5">
              <span className="cb-cheek -left-2.5 top-0 absolute w-1.5 h-1 rounded-full pointer-events-none" />
              <span className="cb-mouth pointer-events-none" />
              <span className="cb-cheek -right-2.5 top-0 absolute w-1.5 h-1 rounded-full pointer-events-none" />
            </div>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-[13px] font-bold leading-tight truncate">
                {title}
              </p>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isLockedOut ? "bg-red-200" : "bg-emerald-300"
                }`}
                aria-hidden="true"
              />
            </div>
            <p className="text-[10.5px] text-white/90 truncate">
              {botFirstName
                ? `Hi ${botFirstName} · ${ambientEnv.label}`
                : `${subtitle} · ${ambientEnv.label}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearConversation}
              aria-label="Clear chat"
              title="Clear chat"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close AI Assistant"
            title="Close"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-white/85 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Lockout Banner */}
      {isLockedOut && (
        <div className="px-3.5 py-2 bg-red-50 border-b border-red-200 text-red-700 text-[11.5px] font-semibold flex items-center gap-2 shrink-0">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>
            Chat paused. Resumes in {formatCountdown(lockRemainingMs)}.
          </span>
        </div>
      )}

      {/* Messages Area */}
      <div
        ref={scrollContainerRef}
        onWheel={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        className="flex-1 min-h-[160px] overflow-y-auto px-3.5 py-3 space-y-2.5 bg-[#fcfaf7] overscroll-contain [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#e2d6c5] hover:[&::-webkit-scrollbar-thumb]:bg-[#d0bfa7]"
      >
        {messages.length === 0 ? (
          <div className="space-y-3 py-1">
            <div className="rounded-2xl bg-gradient-to-br from-white to-[#fff8f1] border border-[#eadfce] p-3.5 text-[12.5px] text-[#4a4238] leading-relaxed shadow-xs">
              <div className="flex items-center justify-between gap-2 mb-1">
                <p className="font-extrabold text-[#181410]">
                  Assalam-o-Alaikum {greetingName}!
                </p>
                <span className="rounded-full bg-orange-100 border border-orange-200 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-[#c2410c]">
                  Live Synced
                </span>
              </div>
              <p>
                {roleScope === "cr_gr"
                  ? `Welcome to your ${roleWord} AI Assistant. I have live access to your entire class ledger, students, payment accounts, settlements, passes, and announcements.`
                  : "Welcome to the Admin AI Assistant. I have full live visibility across all CR & GR accounts, section counts, settlements, party expenses, and announcements."}
              </p>
            </div>
            {starterChips.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {starterChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={sending || isLockedOut}
                    onClick={() => void sendMessage(chip)}
                    className="text-left text-[11.5px] font-medium px-2.5 py-1.5 rounded-xl bg-white border border-[#e7dfd4] text-[#3a332b] hover:border-[#FF6B00] hover:text-[#FF6B00] hover:bg-[#fff7ed] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
            {messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words bg-[#FF6B00] text-white shadow-2xs">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              if (msg.variant === "warning" || msg.variant === "offtopic") {
                const isWarn = msg.variant === "warning";
                return (
                  <div key={msg.id} className="flex justify-start">
                    <div
                      className={`max-w-[90%] rounded-2xl rounded-bl-sm px-3 py-2 text-[12px] leading-relaxed border shadow-2xs ${
                        isWarn
                          ? "bg-red-50 border-red-200 text-red-800"
                          : "bg-amber-50 border-amber-200 text-amber-900"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-[10.5px] uppercase tracking-wide mb-0.5">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>{msg.badge || "Notice"}</span>
                      </div>
                      <p className="whitespace-pre-wrap break-words">
                        {msg.content}
                      </p>
                    </div>
                  </div>
                );
              }

              const isStreamingThis = msg.id === streamingMsgId;
              const displayedContent = isStreamingThis
                ? msg.content.slice(0, streamedChars)
                : msg.content;

              return (
                <div key={msg.id} className="flex flex-col items-start gap-1.5">
                  <div className="max-w-[93%] sm:max-w-[90%] rounded-2xl rounded-bl-sm px-3.5 py-2.5 text-[12.5px] sm:text-[13px] leading-relaxed break-words bg-white border border-[#e7dfd4] text-[#2a241e] shadow-2xs">
                    {renderFormattedAiContent(displayedContent)}
                    {isStreamingThis && (
                      <span
                        aria-hidden="true"
                        className="inline-block ml-0.5 w-1.5 h-3.5 align-middle bg-[#FF6B00] animate-pulse rounded-xs"
                      />
                    )}
                  </div>

                  {!isStreamingThis && msg.actionLinks && msg.actionLinks.length > 0 && (
                    <div className="relative z-10 flex flex-wrap gap-1.5 max-w-[92%]">
                      {msg.actionLinks.map((link) =>
                        link.external ? (
                          <a
                            key={link.href}
                            href={link.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="relative z-10 cursor-pointer inline-flex items-center gap-1 rounded-full bg-[#fff7ed] border border-[#f3d4b4] hover:border-[#FF6B00] hover:bg-[#FF6B00] hover:text-white text-[#c2410c] px-2.5 py-1 text-[11px] font-semibold transition-colors active:scale-[0.98]"
                          >
                            <span>{link.label}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <button
                            key={link.href}
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleActionLinkClick(link.href);
                            }}
                            className="relative z-10 cursor-pointer inline-flex items-center gap-1 rounded-full bg-white border border-[#e7dfd4] hover:border-[#FF6B00] hover:text-[#FF6B00] hover:bg-[#fff7ed] text-[#3a332b] px-2.5 py-1 text-[11px] font-semibold transition-colors active:scale-[0.98]"
                          >
                            <span>{link.label}</span>
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {sending && (
              <div className="flex justify-start" aria-live="polite">
                <div className="rounded-2xl rounded-bl-sm bg-white border border-[#e7dfd4] px-3.5 py-2.5 shadow-2xs flex items-center gap-2">
                  <span className="flex items-center gap-1" aria-hidden="true">
                    <span className="cb-typing-dot w-1.5 h-1.5 rounded-full bg-[#FF6B00]" />
                    <span className="cb-typing-dot w-1.5 h-1.5 rounded-full bg-[#FF6B00]" />
                    <span className="cb-typing-dot w-1.5 h-1.5 rounded-full bg-[#FF6B00]" />
                  </span>
                  <span className="text-[11.5px] font-medium text-[#7c7166]">
                    Typing...
                  </span>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Inline Error Banner */}
      {errorMsg && (
        <div className="px-3.5 py-2 bg-red-50 border-t border-red-200 text-red-700 text-[11.5px] flex items-start gap-1.5 shrink-0">
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Quick Starter Chips when chat already started */}
      {messages.length > 0 && starterChips.length > 0 && (
        <div
          onWheel={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          className="px-3 py-1.5 bg-[#fffdf9] border-t border-[#efe7dc] flex gap-1.5 overflow-x-auto overscroll-contain shrink-0 [&::-webkit-scrollbar]:h-1 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#e2d6c5]"
        >
          {starterChips.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={sending || isLockedOut}
              onClick={() => void sendMessage(chip)}
              className="text-[11px] font-medium px-2 py-1 rounded-full bg-[#faf8f5] border border-[#e7dfd4] text-[#4a4238] hover:border-[#FF6B00] hover:text-[#FF6B00] whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {chip}
            </button>
          ))}
        </div>
      )}

      {/* Single-Line Input Composer */}
      <form
        onSubmit={handleFormSubmit}
        className="px-2.5 py-2 bg-white border-t border-[#e7dfd4] flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          maxLength={MAX_PROMPT_CHARS}
          disabled={isLockedOut}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            isLockedOut
              ? `Paused (${formatCountdown(lockRemainingMs)})...`
              : "Ask anything..."
          }
          aria-label="Ask anything"
          className="flex-1 h-10 rounded-xl border border-[#e7dfd4] bg-[#faf8f5] px-3 text-[16px] sm:text-[13px] text-[#181410] placeholder:text-[#8c8176] focus:outline-none focus:border-[#FF6B00] focus:bg-white disabled:opacity-60 disabled:cursor-not-allowed"
        />
        <button
          type="submit"
          disabled={sending || isLockedOut || !input.trim()}
          aria-label="Send message"
          className="w-10 h-10 rounded-xl bg-[#FF6B00] text-white flex items-center justify-center hover:bg-[#e55f00] disabled:opacity-45 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>

      {/* Subtle Footer Watermark */}
      <div className="px-3 py-1 bg-[#faf8f5] border-t border-[#efe7dc] text-center text-[10px] font-medium text-[#9a8e80] shrink-0">
        Created by Zaid
      </div>
    </div>
  );
}
