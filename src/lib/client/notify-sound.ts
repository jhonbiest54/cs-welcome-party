"use client";

const MUTE_KEY = "awkum_notify_sound_muted";

let sharedCtx: AudioContext | null = null;
let lastPlayedAt = 0;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (sharedCtx) {
    if (sharedCtx.state === "suspended") {
      void sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  }
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedCtx = new Ctor();
    return sharedCtx;
  } catch {
    return null;
  }
}

export function isNotificationSoundMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setNotificationSoundMuted(muted: boolean) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // ignore storage quota errors
  }
}

export function unlockNotificationAudio() {
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }
}

/**
 * Plays a clean, pleasant two-note crystalline chime (C6 -> E6) suitable for
 * student pass alerts, announcements, and CR/Admin notifications.
 */
export function playNotificationTone(force = false) {
  if (!force && isNotificationSoundMuted()) return;
  const nowMs = Date.now();
  if (!force && nowMs - lastPlayedAt < 1200) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  lastPlayedAt = nowMs;
  const t0 = ctx.currentTime;

  try {
    const notes = [
      { freq: 1046.5, start: 0, duration: 0.22, gain: 0.14 }, // C6
      { freq: 1318.51, start: 0.11, duration: 0.34, gain: 0.16 }, // E6
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, t0 + n.start);

      gain.gain.setValueAtTime(0.0001, t0 + n.start);
      gain.gain.exponentialRampToValueAtTime(n.gain, t0 + n.start + 0.018);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        t0 + n.start + n.duration
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0 + n.start);
      osc.stop(t0 + n.start + n.duration + 0.02);
    }
  } catch {
    // Ignore autoplay blocks before first user gesture
  }
}
