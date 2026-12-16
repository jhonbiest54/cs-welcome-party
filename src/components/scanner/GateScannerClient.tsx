"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import jsQR from "jsqr";
import {
  Camera,
  CheckCircle2,
  CloudOff,
  Compass,
  Keyboard,
  Pause,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  X,
  XCircle,
} from "lucide-react";
import { Button, Input } from "@/components/ui";
import { CsLogoFrame } from "@/components/brand/CsLogo";
import { safeRandomId } from "@/lib/client/safe-id";
import { LogoutButton } from "@/components/auth/LogoutButton";
import {
  SCANNER_ONBOARDING_STEPS,
  ScannerOnboardingGuide,
} from "@/components/scanner/ScannerOnboardingGuide";
import {
  getManifestCount,
  listPendingScans,
  lookupManifestByPassHash,
  lookupManifestByRegId,
  markManifestCheckedIn,
  queuePendingScan,
  removePendingScans,
  saveManifest,
  sha256HexClient,
  type ManifestItem,
} from "@/lib/scanner/idb";

interface ScanVerdict {
  result: "VALID" | "DUPLICATE" | "INVALID" | "NOT_ALLOWED" | "INSPECT";
  name?: string;
  reg_id?: string;
  program?: string;
  semester?: number;
  section?: string;
  at?: string;
  inside?: boolean;
  photoUrl?: string | null;
  offline?: boolean;
}

export interface RecentScanEntry {
  id: string;
  clientScanId?: string;
  regId: string;
  name: string;
  classLabel?: string;
  result: ScanVerdict["result"];
  at: string;
  scannerName?: string;
  synced?: boolean;
}

let sharedScannerAudioCtx: AudioContext | null = null;

function getSharedScannerAudioCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (sharedScannerAudioCtx) {
    if (sharedScannerAudioCtx.state === "suspended") {
      void sharedScannerAudioCtx.resume().catch(() => undefined);
    }
    return sharedScannerAudioCtx;
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    sharedScannerAudioCtx = new AudioCtx();
    return sharedScannerAudioCtx;
  } catch {
    return null;
  }
}

function playFeedback(kind: "success" | "warn" | "error") {
  try {
    if (navigator.vibrate) {
      navigator.vibrate(kind === "success" ? [60] : [90, 50, 90]);
    }
    const ctx = getSharedScannerAudioCtx();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === "success" ? "sine" : "triangle";
    osc.frequency.value =
      kind === "success" ? 880 : kind === "warn" ? 440 : 240;
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.19);
  } catch {
    // Ignore audio restrictions
  }
}

export function GateScannerClient({
  staffName,
  eventTitle,
  scannerEnabled,
  strictQrOnly: _strictQrOnly,
  initialShowOnboarding = false,
  initialStats,
  initialScans = [],
}: {
  staffName: string;
  eventTitle: string;
  scannerEnabled: boolean;
  strictQrOnly: boolean;
  initialShowOnboarding?: boolean;
  initialStats: { valid: number; duplicate: number; rejected: number };
  initialScans?: RecentScanEntry[];
}) {
  void _strictQrOnly;
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastCodeRef = useRef<{ value: string; at: number }>({
    value: "",
    at: 0,
  });

  const [showOnboarding, setShowOnboarding] = useState(initialShowOnboarding);
  const [onboardingStep, setOnboardingStep] = useState(0);
  const [mode, setMode] = useState<"CHECKIN" | "INSPECT">("CHECKIN");
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<ScanVerdict | null>(null);
  const verdictRef = useRef<ScanVerdict | null>(null);
  verdictRef.current = verdict;
  const [manualOpen, setManualOpen] = useState(false);
  const [manualRegId, setManualRegId] = useState("");
  const [processing, setProcessing] = useState(false);

  const [online, setOnline] = useState(true);
  const [manifestCount, setManifestCount] = useState(0);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [refreshingCache, setRefreshingCache] = useState(false);
  const [lastManifestAt, setLastManifestAt] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [recentScans, setRecentScans] = useState<RecentScanEntry[]>(initialScans);
  const [scansVisible, setScansVisible] = useState(8);
  const [stats, setStats] = useState(initialStats);

  useEffect(() => {
    setStats(initialStats);
  }, [initialStats]);

  useEffect(() => {
    if (initialScans.length > 0) {
      setRecentScans((prev) => {
        const seenIds = new Set(prev.map((p) => p.clientScanId ?? p.id));
        const merged = [...prev];
        for (const item of initialScans) {
          if (!seenIds.has(item.clientScanId ?? item.id)) {
            merged.push(item);
          }
        }
        return merged;
      });
    }
  }, [initialScans]);

  const syncOfflineQueue = useCallback(async () => {
    try {
      const pending = await listPendingScans();
      setPendingSyncCount(pending.length);
      if (pending.length === 0 || !navigator.onLine) return;

      setSyncing(true);
      let totalSynced = 0;
      const syncedDetailMap = new Map<
        string,
        {
          result: string;
          name?: string;
          reg_id?: string;
          program?: string;
          semester?: number;
          section?: string;
          at?: string;
        }
      >();
      let cursor = pending;
      while (cursor.length > 0 && navigator.onLine) {
        const batch = cursor.slice(0, 50);
        const res = await fetch("/api/scan/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scans: batch }),
        });
        if (!res.ok) break;
        const json = (await res.json().catch(() => null)) as {
          results?: Array<{
            clientScanId: string;
            result: string;
            name?: string;
            reg_id?: string;
            program?: string;
            semester?: number;
            section?: string;
            at?: string;
          }>;
        } | null;
        const validResults = (json?.results ?? []).filter(
          (r) => r.result !== "ERROR"
        );
        const syncedIds = validResults.map((r) => r.clientScanId);
        if (syncedIds.length === 0) break;
        for (const r of validResults) {
          syncedDetailMap.set(r.clientScanId, r);
        }
        totalSynced += syncedIds.length;
        await removePendingScans(syncedIds);
        cursor = await listPendingScans();
        setPendingSyncCount(cursor.length);
      }
      if (totalSynced > 0) {
        setRecentScans((prev) =>
          prev.map((entry) => {
            if (!entry.clientScanId) return entry;
            const synced = syncedDetailMap.get(entry.clientScanId);
            if (!synced) return entry;
            const resolvedResult: ScanVerdict["result"] =
              synced.result === "VALID" ||
              synced.result === "DUPLICATE" ||
              synced.result === "INVALID" ||
              synced.result === "NOT_ALLOWED" ||
              synced.result === "INSPECT"
                ? synced.result
                : entry.result;
            return {
              ...entry,
              name: synced.name ?? entry.name,
              regId: synced.reg_id ?? entry.regId,
              classLabel: synced.program
                ? `${synced.program.toUpperCase()} · Sem ${synced.semester ?? ""} (${synced.section ?? ""})`
                : entry.classLabel,
              result: resolvedResult,
              synced: true,
            };
          })
        );
        setSyncNotice(
          `Synced ${totalSynced} offline scan${totalSynced === 1 ? "" : "s"} to Admin`
        );
        setTimeout(() => setSyncNotice(null), 4000);
        router.refresh();
      }
    } catch {
      // Retry on next online event or interval
    } finally {
      setSyncing(false);
    }
  }, [router]);

  const refreshManifest = useCallback(async () => {
    setRefreshingCache(true);
    try {
      const res = await fetch("/api/scanner/manifest", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        items?: ManifestItem[];
      };
      if (json.ok && Array.isArray(json.items)) {
        await saveManifest(json.items);
        setManifestCount(json.items.length);
        setLastManifestAt(
          new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })
        );
      }
    } catch {
      // Offline; keep existing IndexedDB manifest
    } finally {
      setRefreshingCache(false);
    }
  }, []);

  // Register SW, online listeners, periodic multi-scanner sync, and Wake Lock
  useEffect(() => {
    setOnline(navigator.onLine);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }

    getManifestCount()
      .then((n) => setManifestCount((prev) => (prev === 0 ? n : prev)))
      .catch(() => undefined);
    syncOfflineQueue().then(() => refreshManifest());

    const syncTimer = setInterval(() => {
      if (navigator.onLine && document.visibilityState === "visible") {
        syncOfflineQueue().then(() => refreshManifest());
      }
    }, 45000);

    const onOnline = () => {
      setOnline(true);
      syncOfflineQueue().then(() => refreshManifest());
    };
    const onOffline = () => setOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    let wakeLock: WakeLockSentinel | null = null;
    const requestWakeLock = () => {
      if ("wakeLock" in navigator && document.visibilityState === "visible") {
        navigator.wakeLock
          .request("screen")
          .then((wl) => {
            wakeLock = wl;
          })
          .catch(() => undefined);
      }
    };
    requestWakeLock();
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(syncTimer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisibility);
      wakeLock?.release().catch(() => undefined);
    };
  }, [refreshManifest, syncOfflineQueue]);

  const applyVerdict = useCallback(
    (v: ScanVerdict, clientScanId?: string) => {
      setVerdict(v);
      if (v.result === "VALID") {
        setStats((s) => ({ ...s, valid: s.valid + 1 }));
      } else if (v.result === "DUPLICATE") {
        setStats((s) => ({ ...s, duplicate: s.duplicate + 1 }));
      } else if (v.result === "INVALID" || v.result === "NOT_ALLOWED") {
        setStats((s) => ({ ...s, rejected: s.rejected + 1 }));
      }
      playFeedback(
        v.result === "VALID" || v.result === "INSPECT"
          ? "success"
          : v.result === "DUPLICATE"
            ? "error"
            : "warn"
      );
      setRecentScans((prev) => [
        {
          id: safeRandomId(),
          clientScanId,
          regId: v.reg_id ?? "UNKNOWN",
          name: v.name ?? v.result,
          classLabel: v.program
            ? `${v.program.toUpperCase()} · Sem ${v.semester ?? ""} (${v.section ?? ""})`
            : undefined,
          result: v.result,
          at: new Date().toLocaleTimeString("en-PK", {
            timeZone: "Asia/Karachi",
            hour: "2-digit",
            minute: "2-digit",
            hour12: true,
          }),
          scannerName: staffName,
          synced: !v.offline,
        },
        ...prev,
      ]);
    },
    [staffName]
  );

  function finishScannerOnboarding() {
    setShowOnboarding(false);
    fetch("/api/cr/onboarding-seen", { method: "POST" }).catch(() => undefined);
  }

  function goToScannerStep(nextStep: number) {
    const clamped = Math.max(
      0,
      Math.min(SCANNER_ONBOARDING_STEPS.length - 1, nextStep)
    );
    setOnboardingStep(clamped);
    if (SCANNER_ONBOARDING_STEPS[clamped]?.pointsTo === "manual") {
      setManualOpen(true);
    }
  }

  const processingRef = useRef(false);

  const verifyPassPayload = useCallback(
    async (payload: { passHash?: string; regId?: string }) => {
      if (processingRef.current) return;
      processingRef.current = true;
      setProcessing(true);
      const clientScanId = safeRandomId();
      const scannedAt = new Date().toISOString();

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2500);

        const res = await fetch("/api/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload,
            mode,
            clientScanId,
            scannedAt,
          }),
          signal: controller.signal,
        });
        clearTimeout(timeout);

        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          verdict?: ScanVerdict;
          error?: string;
        } | null;

        if (res.ok && json?.ok && json.verdict) {
          if (
            (json.verdict.result === "VALID" ||
              json.verdict.result === "DUPLICATE") &&
            mode === "CHECKIN"
          ) {
            if (payload.passHash && /^[a-f0-9]{64}$/i.test(payload.passHash)) {
              const sha = await sha256HexClient(
                payload.passHash.trim().toLowerCase()
              );
              await markManifestCheckedIn(sha, json.verdict.at ?? scannedAt);
            } else if (json.verdict.reg_id) {
              const item = await lookupManifestByRegId(json.verdict.reg_id);
              if (item) {
                await markManifestCheckedIn(
                  item.tokenSha256,
                  json.verdict.at ?? scannedAt
                );
              }
            }
          }
          applyVerdict(json.verdict, clientScanId);
          return;
        }
      } catch {
        // Offline or > 2.5s latency -> fall back to IndexedDB manifest
      } finally {
        processingRef.current = false;
        setProcessing(false);
      }

      const item =
        payload.passHash && /^[a-f0-9]{64}$/i.test(payload.passHash)
          ? await lookupManifestByPassHash(payload.passHash)
          : payload.regId
            ? await lookupManifestByRegId(payload.regId)
            : null;

      if (item) {
        if (mode === "INSPECT") {
          applyVerdict(
            {
              result: "INSPECT",
              name: item.name,
              reg_id: item.regId,
              program: item.program,
              semester: item.semester,
              section: item.section,
              inside: item.checkedIn,
              at: item.checkedInAt ?? undefined,
              offline: true,
            },
            clientScanId
          );
          return;
        }
        if (item.checkedIn) {
          if (payload.passHash) {
            await queuePendingScan({
              clientScanId,
              passHash: payload.passHash.trim().toLowerCase(),
              mode,
              scannedAt,
            });
            const pending = await listPendingScans();
            setPendingSyncCount(pending.length);
          }
          applyVerdict(
            {
              result: "DUPLICATE",
              name: item.name,
              reg_id: item.regId,
              program: item.program,
              semester: item.semester,
              section: item.section,
              at: item.checkedInAt ?? undefined,
              offline: true,
            },
            clientScanId
          );
          return;
        }
        await markManifestCheckedIn(item.tokenSha256, scannedAt);
        if (payload.passHash && /^[a-f0-9]{64}$/i.test(payload.passHash)) {
          await queuePendingScan({
            clientScanId,
            passHash: payload.passHash.toLowerCase(),
            mode,
            scannedAt,
          });
          const pending = await listPendingScans();
          setPendingSyncCount(pending.length);
        }
        applyVerdict(
          {
            result: "VALID",
            name: item.name,
            reg_id: item.regId,
            program: item.program,
            semester: item.semester,
            section: item.section,
            offline: true,
          },
          clientScanId
        );
      } else {
        if (payload.passHash && mode === "CHECKIN") {
          await queuePendingScan({
            clientScanId,
            passHash: payload.passHash.trim(),
            mode,
            scannedAt,
          });
          const pending = await listPendingScans();
          setPendingSyncCount(pending.length);
        }
        applyVerdict({ result: "INVALID", offline: true }, clientScanId);
      }
      processingRef.current = false;
      setProcessing(false);
    },
    [applyVerdict, mode]
  );

  // Camera + BarcodeDetector / jsQR loop
  useEffect(() => {
    if (!scannerEnabled || !cameraActive) return;

    let stopped = false;
    let stream: MediaStream | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    async function openCameraStream(): Promise<MediaStream> {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== "function"
      ) {
        const isInsecureOrigin =
          typeof window !== "undefined" && window.isSecureContext === false;
        throw new Error(
          isInsecureOrigin ? "INSECURE_CONTEXT" : "NO_MEDIA_DEVICES"
        );
      }

      const attempts: MediaStreamConstraints[] = [
        {
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 960 },
            height: { ideal: 540 },
            frameRate: { ideal: 15, max: 20 },
          },
          audio: false,
        },
        {
          video: { facingMode: "environment", frameRate: { ideal: 15, max: 20 } },
          audio: false,
        },
        {
          video: true,
          audio: false,
        },
      ];

      let lastErr: unknown;
      for (const constraints of attempts) {
        try {
          return await navigator.mediaDevices.getUserMedia(constraints);
        } catch (err) {
          lastErr = err;
          const errName =
            err && typeof err === "object" && "name" in err
              ? String((err as { name?: unknown }).name)
              : "";
          if (
            errName === "NotAllowedError" ||
            errName === "PermissionDeniedError" ||
            errName === "NotFoundError"
          ) {
            throw err;
          }
        }
      }
      throw lastErr;
    }

    async function startCamera() {
      try {
        setCameraError(null);
        stream = await openCameraStream();
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        video.srcObject = stream;
        video.setAttribute("playsinline", "true");
        await video.play();

        const hasNative = "BarcodeDetector" in window;
        const detector = hasNative
          ? new (
              window as unknown as {
                BarcodeDetector: new (opts: { formats: string[] }) => {
                  detect: (
                    src: HTMLVideoElement
                  ) => Promise<Array<{ rawValue?: string }>>;
                };
              }
            ).BarcodeDetector({ formats: ["qr_code"] })
          : null;

        const tick = async () => {
          if (stopped) return;
          const video = videoRef.current;
          if (
            document.visibilityState === "visible" &&
            !verdictRef.current &&
            video &&
            video.readyState >= 2
          ) {
            let detected = "";

            if (detector) {
              try {
                const codes = await detector.detect(video);
                detected = codes[0]?.rawValue ?? "";
              } catch {
                // Fall through only if native detector throws
              }
            } else if (canvasRef.current) {
              const canvas = canvasRef.current;
              const size = 280;
              if (canvas.width !== size) canvas.width = size;
              if (canvas.height !== size) canvas.height = size;
              const ctx = canvas.getContext("2d", { willReadFrequently: true });
              if (ctx && video.videoWidth > 0 && video.videoHeight > 0) {
                const side = Math.min(video.videoWidth, video.videoHeight);
                const sx = (video.videoWidth - side) / 2;
                const sy = (video.videoHeight - side) / 2;
                ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);
                const imgData = ctx.getImageData(0, 0, size, size);
                const qr = jsQR(imgData.data, size, size, {
                  inversionAttempts: "dontInvert",
                });
                if (qr?.data) detected = qr.data;
              }
            }

            if (detected) {
              const now = Date.now();
              if (
                detected !== lastCodeRef.current.value ||
                now - lastCodeRef.current.at > 1300
              ) {
                lastCodeRef.current = { value: detected, at: now };
                verifyPassPayload({ passHash: detected });
              }
            }
          }
          // ~10 fps polling saves battery & heat during daytime gate operation
          if (!stopped) {
            timerId = setTimeout(tick, 100);
          }
        };

        timerId = setTimeout(tick, 100);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        const errName =
          err && typeof err === "object" && "name" in err
            ? String((err as { name?: unknown }).name)
            : "";

        if (msg === "INSECURE_CONTEXT") {
          setCameraError(
            "Phone browsers block camera on http:// LAN IPs. Open via HTTPS (Vercel) or use Manual Verification below."
          );
        } else if (
          errName === "NotAllowedError" ||
          errName === "PermissionDeniedError"
        ) {
          setCameraError(
            "Camera permission denied. Allow camera access in browser site settings or use Manual Verification below."
          );
        } else if (errName === "NotFoundError") {
          setCameraError(
            "No camera detected on this device. Use Manual Verification (Reg ID or CNIC) below."
          );
        } else if (errName === "NotReadableError") {
          setCameraError(
            "Camera is already in use by another app or browser tab. Close it and tap Start Camera again."
          );
        } else {
          setCameraError(
            "Could not start camera on this browser. Allow camera permission or use Manual Verification below."
          );
        }
        setManualOpen(true);
        setCameraActive(false);
      }
    }

    startCamera();

    return () => {
      stopped = true;
      if (timerId) clearTimeout(timerId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraActive, scannerEnabled, verifyPassPayload]);

  async function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    if (!manualRegId.trim()) return;
    await verifyPassPayload({ regId: manualRegId });
    setManualRegId("");
  }

  if (!scannerEnabled) {
    return (
      <main className="min-h-[100dvh] bg-[#0a0f1c] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-amber-500/40 bg-slate-900 p-6 text-center space-y-4">
          <ShieldAlert className="h-10 w-10 text-amber-400 mx-auto" />
          <h1 className="text-xl font-extrabold">Gate Scanner Disabled</h1>
          <p className="text-sm text-slate-300">
            An administrator has disabled gate scanning in Event Settings.
          </p>
          <LogoutButton
            redirectTo="/login"
            label="Sign Out"
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 text-sm font-semibold text-slate-200"
          />
        </div>
      </main>
    );
  }

  const activeGuideTarget = showOnboarding
    ? SCANNER_ONBOARDING_STEPS[onboardingStep]?.pointsTo
    : null;

  return (
    <main className="min-h-[100dvh] overflow-x-clip bg-[#0a0f1c] text-white flex flex-col lg:grid lg:grid-cols-12 pb-8 lg:pb-0">
      {/* Left / Mobile Main Camera Column */}
      <section className="relative z-10 isolate bg-[#0a0f1c] lg:col-span-7 flex flex-col p-4 sm:p-6 gap-4">
        {/* Top Status Bar — full Gate Scanner name visible on mobile */}
        <header className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <CsLogoFrame size="sm" variant="dark" priority />
              <div className="min-w-0">
                <p className="font-mono-code text-[10px] font-bold uppercase tracking-wider text-orange-400 truncate">
                  {eventTitle}
                </p>
                <p className="text-sm sm:text-base font-extrabold text-white truncate">
                  Gate: {staffName}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowOnboarding(true);
                  goToScannerStep(0);
                }}
                aria-label="Open scanner guide"
                className="min-h-[38px] inline-flex items-center gap-1 rounded-xl border border-orange-500/40 bg-orange-500/15 px-2.5 text-xs font-bold text-orange-300 hover:bg-orange-500/25 cursor-pointer"
              >
                <Compass className="h-3.5 w-3.5 shrink-0" />
                <span>Guide</span>
              </button>

              <LogoutButton
                redirectTo="/login"
                label="Sign out"
                iconOnly
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-300"
              />
            </div>
          </div>

          <div
            className={`flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs ${
              activeGuideTarget === "cache"
                ? "ring-2 ring-orange-500"
                : ""
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {online ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              )}
              <span className="font-semibold text-slate-200 truncate">
                {online ? "Online" : "Offline"} · {manifestCount} cached
                {lastManifestAt ? ` (${lastManifestAt})` : ""}
              </span>
            </div>
            <button
              type="button"
              onClick={async () => {
                await syncOfflineQueue();
                await refreshManifest();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:border-orange-400 px-2.5 py-1 text-[11px] font-bold text-white shrink-0 cursor-pointer"
            >
              {pendingSyncCount > 0 && (
                <span className="rounded-full bg-orange-600 px-1.5 py-0.5 text-[10px]">
                  {pendingSyncCount}
                </span>
              )}
              <RefreshCw
                className={`h-3 w-3 ${syncing || refreshingCache ? "animate-spin text-orange-400" : ""}`}
              />
              <span>{syncing ? "Syncing..." : "Sync Now"}</span>
            </button>
          </div>
        </header>

        {showOnboarding && (
          <ScannerOnboardingGuide
            step={onboardingStep}
            onSelectStep={goToScannerStep}
            onBack={() => goToScannerStep(onboardingStep - 1)}
            onNext={() => goToScannerStep(onboardingStep + 1)}
            onFinish={finishScannerOnboarding}
          />
        )}

        {syncNotice && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/40 bg-emerald-950/60 px-3 py-2 text-xs font-semibold text-emerald-200 flex items-center gap-2"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{syncNotice}</span>
          </div>
        )}

        {/* Compact Square Camera Viewfinder */}
        <div className="flex items-center justify-center py-1">
          <div
            className={`relative isolate transform-gpu w-full max-w-[330px] aspect-square rounded-3xl border-2 border-slate-700/80 bg-slate-950 overflow-hidden flex items-center justify-center shadow-2xl ${
              activeGuideTarget === "camera"
                ? "ring-2 ring-orange-500 ring-offset-2 ring-offset-[#0a0f1c]"
                : ""
            }`}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={
                cameraActive ? "block h-full w-full object-cover" : "hidden"
              }
            />
            <canvas ref={canvasRef} className="hidden" />

            {/* Target Corner Guides + Live Badge + Pause Camera Button */}
            {cameraActive && (
              <>
                <div className="pointer-events-none absolute inset-6">
                  <span className="absolute top-0 left-0 h-7 w-7 border-t-4 border-l-4 border-orange-400 rounded-tl-xl" />
                  <span className="absolute top-0 right-0 h-7 w-7 border-t-4 border-r-4 border-orange-400 rounded-tr-xl" />
                  <span className="absolute bottom-0 left-0 h-7 w-7 border-b-4 border-l-4 border-orange-400 rounded-bl-xl" />
                  <span className="absolute bottom-0 right-0 h-7 w-7 border-b-4 border-r-4 border-orange-400 rounded-br-xl" />
                </div>
                <span className="pointer-events-none absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-slate-950/90 px-2.5 py-1 font-mono-code text-[10px] font-bold text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  LIVE · SCANNING
                </span>
                <button
                  type="button"
                  onClick={() => setCameraActive(false)}
                  className="absolute top-3 right-3 z-10 min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-slate-950/90 px-3 text-xs font-bold text-white cursor-pointer active:scale-[0.97] transition-all"
                >
                  <Pause className="h-3.5 w-3.5 text-orange-400" />
                  Pause
                </button>
              </>
            )}

            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center space-y-3.5 bg-slate-950">
                <Camera className="h-10 w-10 text-orange-400" />
                <div className="space-y-1">
                  <p className="font-bold text-sm sm:text-base">
                    Ready to Scan Passes
                  </p>
                  <p className="text-xs text-slate-400">
                    {cameraError ??
                      "Tap Start Camera to scan student QR entry passes."}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  onClick={() => setCameraActive(true)}
                >
                  <Camera className="h-4 w-4" />
                  Start Camera
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Thumb-zone Controls */}
        <div className="space-y-3 pb-[env(safe-area-inset-bottom)]">
          {/* Live Scanner Entry Stats */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2 py-2">
              <p className="font-mono-code text-base font-extrabold text-emerald-300">
                {stats.valid}
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-200/80">
                Entered
              </p>
            </div>
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 py-2">
              <p className="font-mono-code text-base font-extrabold text-rose-300">
                {stats.duplicate}
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-200/80">
                Duplicate
              </p>
            </div>
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-2 py-2">
              <p className="font-mono-code text-base font-extrabold text-amber-300">
                {stats.rejected}
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-200/80">
                Rejected
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-800 bg-slate-900 p-1.5">
            {(["CHECKIN", "INSPECT"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`min-h-[44px] rounded-xl text-xs font-extrabold tracking-wider ${
                  mode === m
                    ? "bg-orange-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {m === "CHECKIN" ? "GATE CHECK-IN" : "INSPECT ONLY"}
              </button>
            ))}
          </div>

          <div
            className={`rounded-xl ${
              activeGuideTarget === "manual"
                ? "ring-2 ring-orange-500 ring-offset-2 ring-offset-[#0a0f1c]"
                : ""
            }`}
          >
            {!manualOpen ? (
              <button
                type="button"
                onClick={() => setManualOpen(true)}
                className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 hover:border-orange-500/60 text-xs font-bold text-slate-100 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Keyboard className="h-4 w-4 text-orange-400" />
                Manual Verification (Reg ID or CNIC)
              </button>
            ) : (
              <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
                <div className="flex-1">
                  <Input
                    placeholder="Reg ID (1234) or 13-digit CNIC"
                    value={manualRegId}
                    onChange={(e) =>
                      setManualRegId(e.target.value.toUpperCase())
                    }
                    aria-label="Manual Registration ID or CNIC"
                    className="bg-slate-900 border-slate-700 text-white placeholder:text-slate-400"
                  />
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={processing}
                  disabled={!manualRegId.trim()}
                >
                  Verify
                </Button>
                <button
                  type="button"
                  aria-label="Close manual entry"
                  onClick={() => setManualOpen(false)}
                  className="min-h-[48px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-300 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* Mobile & Desktop Live Recent Gate Verifications */}
      <aside className="relative z-10 isolate flex flex-col lg:col-span-5 border-t lg:border-t-0 lg:border-l border-slate-800 bg-[#0d1424] p-4 sm:p-6 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-extrabold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-orange-400 shrink-0" />
            Recent Gate Verifications
          </h2>
          <span className="font-mono-code text-xs text-slate-400 shrink-0">
            {recentScans.length} total
          </span>
        </div>

        <div className="space-y-2.5 lg:flex-1 lg:overflow-y-auto">
          {recentScans.length === 0 ? (
            <p className="text-xs text-slate-500">
              Scanned passes &amp; synced records will appear here with student and scanner details.
            </p>
          ) : (
            <>
              {recentScans.slice(0, scansVisible).map((s) => (
                <div
                  key={s.id}
                  className="rounded-2xl border border-slate-800 bg-slate-900/95 p-3.5 space-y-1.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-sm text-white truncate">
                      {s.name}
                    </p>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono-code text-[10px] font-bold ${
                        s.result === "VALID"
                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                          : s.result === "DUPLICATE"
                            ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                            : s.result === "INSPECT"
                              ? "bg-slate-700 text-slate-200 border border-slate-600"
                              : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                      }`}
                    >
                      {s.result}
                    </span>
                  </div>
                  <p className="font-mono-code text-[11px] text-orange-300">
                    {s.regId}
                    {s.classLabel ? ` · ${s.classLabel}` : ""}
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="truncate">
                      Gate: <strong className="text-slate-200">{s.scannerName ?? staffName}</strong>
                    </span>
                    <span className="shrink-0 font-mono-code">
                      {s.at} · {s.synced === false ? "Pending sync" : "Synced"}
                    </span>
                  </div>
                </div>
              ))}
              {recentScans.length > scansVisible && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setScansVisible((v) => v + 8)}
                    className="min-h-[38px] flex-1 rounded-xl bg-orange-600 hover:bg-orange-500 px-3 text-xs font-bold text-white cursor-pointer"
                  >
                    Load {Math.min(8, recentScans.length - scansVisible)} More
                  </button>
                  {recentScans.length - scansVisible > 8 && (
                    <button
                      type="button"
                      onClick={() => setScansVisible(recentScans.length)}
                      className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200 cursor-pointer"
                    >
                      All ({recentScans.length})
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </aside>

      {/* Full-Screen Color Verdict Overlay */}
      {verdict && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setVerdict(null)}
          className={`fixed inset-0 z-50 flex flex-col items-center justify-center p-6 text-center cursor-pointer ${
            verdict.result === "VALID"
              ? "bg-emerald-600"
              : verdict.result === "DUPLICATE"
                ? "bg-rose-600"
                : verdict.result === "INSPECT"
                  ? "bg-slate-900"
                  : "bg-amber-600"
          }`}
        >
          <div className="max-w-sm w-full space-y-5">
            {verdict.photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={verdict.photoUrl}
                alt={verdict.name ?? "Student"}
                className="mx-auto h-28 w-28 rounded-full object-cover border-4 border-white shadow-2xl"
              />
            )}

            <div className="flex justify-center">
              {verdict.result === "VALID" || verdict.result === "INSPECT" ? (
                <CheckCircle2 className="h-16 w-16 text-white" />
              ) : verdict.result === "DUPLICATE" ? (
                <XCircle className="h-16 w-16 text-white" />
              ) : (
                <ShieldAlert className="h-16 w-16 text-white" />
              )}
            </div>

            <div className="space-y-1">
              <p className="font-mono-code text-3xl font-black tracking-tight text-white">
                {verdict.result}
              </p>
              {verdict.name && (
                <p className="text-xl font-extrabold text-white">
                  {verdict.name}
                </p>
              )}
              {verdict.reg_id && (
                <p className="font-mono-code text-sm text-white/90">
                  {verdict.reg_id}
                  {verdict.program ? ` · ${verdict.program.toUpperCase()}` : ""}
                  {verdict.semester ? ` Sem ${verdict.semester}` : ""}
                  {verdict.section ? ` (${verdict.section})` : ""}
                </p>
              )}
              <p className="text-xs font-semibold text-white/85">
                Verified by Gate: {staffName}
              </p>
              {verdict.result === "DUPLICATE" && verdict.at && (
                <p className="text-sm font-semibold text-white/90 pt-1">
                  Already checked in at{" "}
                  {new Date(verdict.at).toLocaleTimeString()}
                </p>
              )}
              {verdict.offline && (
                <p className="text-xs font-mono-code text-white/80 pt-1">
                  Verified offline via IndexedDB · Queued for sync
                </p>
              )}
            </div>

            <p className="text-xs font-semibold uppercase tracking-wider text-white/80 pt-4">
              Tap anywhere to scan next pass
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
