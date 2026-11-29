"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import jsQR from "jsqr";
import {
  Camera,
  CheckCircle2,
  CloudOff,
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
import { LogoutButton } from "@/components/auth/LogoutButton";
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

interface RecentScanEntry {
  id: string;
  regId: string;
  name: string;
  result: ScanVerdict["result"];
  at: string;
}

function playFeedback(kind: "success" | "warn" | "error") {
  try {
    if (navigator.vibrate) {
      navigator.vibrate(kind === "success" ? [60] : [90, 50, 90]);
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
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
  strictQrOnly,
  initialStats,
}: {
  staffName: string;
  eventTitle: string;
  scannerEnabled: boolean;
  strictQrOnly: boolean;
  initialStats: { valid: number; duplicate: number; rejected: number };
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastCodeRef = useRef<{ value: string; at: number }>({
    value: "",
    at: 0,
  });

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
  const [recentScans, setRecentScans] = useState<RecentScanEntry[]>([]);
  const [stats, setStats] = useState(initialStats);

  const syncOfflineQueue = useCallback(async () => {
    try {
      const pending = await listPendingScans();
      setPendingSyncCount(pending.length);
      if (pending.length === 0 || !navigator.onLine) return;

      setSyncing(true);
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
          results?: Array<{ clientScanId: string; result: string }>;
        } | null;
        const syncedIds = (json?.results ?? [])
          .filter((r) => r.result !== "ERROR")
          .map((r) => r.clientScanId);
        if (syncedIds.length === 0) break;
        await removePendingScans(syncedIds);
        cursor = await listPendingScans();
        setPendingSyncCount(cursor.length);
      }
    } catch {
      // Retry on next online event or interval
    } finally {
      setSyncing(false);
    }
  }, []);

  const refreshManifest = useCallback(async () => {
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
      }
    } catch {
      // Offline; keep existing IndexedDB manifest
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
    }, 12000);

    const onOnline = () => {
      setOnline(true);
      syncOfflineQueue().then(() => refreshManifest());
    };
    const onOffline = () => setOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    let wakeLock: WakeLockSentinel | null = null;
    if ("wakeLock" in navigator) {
      navigator.wakeLock
        .request("screen")
        .then((wl) => {
          wakeLock = wl;
        })
        .catch(() => undefined);
    }

    return () => {
      clearInterval(syncTimer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      wakeLock?.release().catch(() => undefined);
    };
  }, [refreshManifest, syncOfflineQueue]);

  const applyVerdict = useCallback((v: ScanVerdict) => {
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
        id: crypto.randomUUID(),
        regId: v.reg_id ?? "UNKNOWN",
        name: v.name ?? v.result,
        result: v.result,
        at: new Date().toLocaleTimeString(),
      },
      ...prev.slice(0, 14),
    ]);
  }, []);

  const verifyPassPayload = useCallback(
    async (payload: { passHash?: string; regId?: string }) => {
      if (processing) return;
      setProcessing(true);
      const clientScanId = crypto.randomUUID();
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
          applyVerdict(json.verdict);
          return;
        }
      } catch {
        // Offline or > 1.5s latency -> fall back to IndexedDB manifest
      } finally {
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
          applyVerdict({
            result: "INSPECT",
            name: item.name,
            reg_id: item.regId,
            program: item.program,
            semester: item.semester,
            section: item.section,
            inside: item.checkedIn,
            at: item.checkedInAt ?? undefined,
            offline: true,
          });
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
          applyVerdict({
            result: "DUPLICATE",
            name: item.name,
            reg_id: item.regId,
            at: item.checkedInAt ?? undefined,
            offline: true,
          });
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
        applyVerdict({
          result: "VALID",
          name: item.name,
          reg_id: item.regId,
          program: item.program,
          semester: item.semester,
          section: item.section,
          offline: true,
        });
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
        applyVerdict({ result: "INVALID", offline: true });
      }
    },
    [applyVerdict, mode, processing]
  );

  // Camera + BarcodeDetector / jsQR loop
  useEffect(() => {
    if (!scannerEnabled || !cameraActive) return;

    let stopped = false;
    let stream: MediaStream | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    async function startCamera() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "environment",
            width: { ideal: 640 },
            height: { ideal: 640 },
            frameRate: { ideal: 10, max: 12 },
          },
          audio: false,
        });
        if (stopped || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraError(null);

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
          if (!verdictRef.current && video && video.readyState >= 2) {
            let detected = "";

            if (detector) {
              try {
                const codes = await detector.detect(video);
                detected = codes[0]?.rawValue ?? "";
              } catch {
                // Fall through to jsQR
              }
            }

            if (!detected && canvasRef.current) {
              const canvas = canvasRef.current;
              const size = 280;
              canvas.width = size;
              canvas.height = size;
              const ctx = canvas.getContext("2d", { willReadFrequently: true });
              if (ctx && video.videoWidth > 0 && video.videoHeight > 0) {
                const side = Math.min(video.videoWidth, video.videoHeight);
                const sx = (video.videoWidth - side) / 2;
                const sy = (video.videoHeight - side) / 2;
                ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);
                const imgData = ctx.getImageData(0, 0, size, size);
                const qr = jsQR(imgData.data, size, size, {
                  inversionAttempts: "attemptBoth",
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
      } catch {
        setCameraError(
          "Camera permission denied or unavailable. Use manual Reg ID or allow camera access."
        );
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

  return (
    <main className="min-h-[100dvh] bg-[#0a0f1c] text-white flex flex-col lg:grid lg:grid-cols-12">
      {/* Left / Mobile Main Camera Column */}
      <section className="lg:col-span-7 flex flex-col min-h-[100dvh] lg:min-h-0 p-4 sm:p-6 justify-between gap-4">
        {/* Top Status Bar */}
        <header className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono-code text-[10px] font-bold uppercase tracking-wider text-orange-400">
              {eventTitle}
            </p>
            <p className="text-sm font-bold truncate">Gate: {staffName}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                refreshManifest();
                syncOfflineQueue();
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200"
            >
              {online ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-amber-400" />
              )}
              <span>{manifestCount} cached</span>
              {pendingSyncCount > 0 && (
                <span className="rounded-full bg-orange-600 px-1.5 py-0.5 text-[10px]">
                  {pendingSyncCount}
                </span>
              )}
              <RefreshCw
                className={`h-3 w-3 ${syncing ? "animate-spin" : ""}`}
              />
            </button>

            <LogoutButton
              redirectTo="/login"
              label="Sign out"
              iconOnly
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-300"
            />
          </div>
        </header>

        {/* Compact Square Camera Viewfinder */}
        <div className="flex items-center justify-center py-1">
          <div className="relative w-full max-w-[330px] aspect-square rounded-3xl border-2 border-slate-700/80 bg-slate-950 overflow-hidden flex items-center justify-center shadow-2xl">
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full object-cover"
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
                <span className="pointer-events-none absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-slate-950/80 backdrop-blur-md px-2.5 py-1 font-mono-code text-[10px] font-bold text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  LIVE · 10 FPS
                </span>
                <button
                  type="button"
                  onClick={() => setCameraActive(false)}
                  className="absolute top-3 right-3 z-10 min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-slate-950/80 backdrop-blur-md px-3 text-xs font-bold text-white cursor-pointer active:scale-[0.97] transition-all"
                >
                  <Pause className="h-3.5 w-3.5 text-orange-400" />
                  Pause
                </button>
              </>
            )}

            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center space-y-3.5 bg-slate-950/92">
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

          {!strictQrOnly && (
            <div>
              {!manualOpen ? (
                <button
                  type="button"
                  onClick={() => setManualOpen(true)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-900 text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-2"
                >
                  <Keyboard className="h-4 w-4 text-orange-400" />
                  Manual Reg ID Entry
                </button>
              ) : (
                <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
                  <div className="flex-1">
                    <Input
                      placeholder="AWKUM-CS-2026-1234 or 1234"
                      value={manualRegId}
                      onChange={(e) =>
                        setManualRegId(e.target.value.toUpperCase())
                      }
                      aria-label="Manual Registration ID"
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
                    className="min-h-[48px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-slate-300"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Desktop Right Column: Live Recent Scans */}
      <aside className="hidden lg:flex lg:col-span-5 flex-col border-l border-slate-800 bg-slate-950/60 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-extrabold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-orange-400" />
            Recent Gate Verifications
          </h2>
          <span className="font-mono-code text-xs text-slate-400">
            {recentScans.length} this session
          </span>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2.5">
          {recentScans.length === 0 ? (
            <p className="text-xs text-slate-500">
              Scanned passes will appear here in real time.
            </p>
          ) : (
            recentScans.map((s) => (
              <div
                key={s.id}
                className="rounded-2xl border border-slate-800 bg-slate-900/90 p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-bold text-sm truncate">{s.name}</p>
                  <p className="font-mono-code text-xs text-slate-400">
                    {s.regId} · {s.at}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 font-mono-code text-[11px] font-bold ${
                    s.result === "VALID"
                      ? "bg-emerald-500/20 text-emerald-300"
                      : s.result === "DUPLICATE"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {s.result}
                </span>
              </div>
            ))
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
                </p>
              )}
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
