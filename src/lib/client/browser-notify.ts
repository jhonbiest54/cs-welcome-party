"use client";

import { playNotificationTone } from "@/lib/client/notify-sound";

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration("/");
    if (existing) return existing;
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

export function getBrowserNotificationPref(storageKey: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(storageKey) === "1";
  } catch {
    return false;
  }
}

export function setBrowserNotificationPref(storageKey: string, enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, enabled ? "1" : "0");
  } catch {
    // ignore storage quota errors
  }
}

async function requestPermissionCompat(): Promise<NotificationPermission> {
  if (typeof Notification === "undefined") return "denied";
  if (Notification.permission === "granted" || Notification.permission === "denied") {
    return Notification.permission;
  }
  return await new Promise<NotificationPermission>((resolve) => {
    try {
      const maybePromise = Notification.requestPermission((legacyPerm) => {
        resolve(legacyPerm);
      });
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(resolve).catch(() => resolve(Notification.permission));
      }
    } catch {
      resolve(Notification.permission);
    }
  });
}

export async function enableBrowserNotifications(storageKey: string): Promise<{
  ok: boolean;
  permission?: NotificationPermission;
  reason?: string;
}> {
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    setBrowserNotificationPref(storageKey, false);
    return {
      ok: false,
      reason:
        "Phone browsers block notifications on http:// LAN IPs. Open on https:// (Vercel) or localhost on PC.",
    };
  }

  if (!isBrowserNotificationSupported()) {
    return {
      ok: false,
      reason: "Browser notifications are not supported on this browser.",
    };
  }

  const permission = await requestPermissionCompat();

  if (permission === "denied") {
    setBrowserNotificationPref(storageKey, false);
    return {
      ok: false,
      permission,
      reason:
        "Notifications are blocked for this site. Click the site settings icon in the address bar -> Allow Notifications, then try again.",
    };
  }

  if (permission !== "granted") {
    setBrowserNotificationPref(storageKey, false);
    return {
      ok: false,
      permission,
      reason:
        "Permission prompt was dismissed. Click Turn On and select Allow in the browser prompt.",
    };
  }

  await registerNotificationServiceWorker();
  setBrowserNotificationPref(storageKey, true);
  sendBrowserNotification(
    "Notifications Active",
    "You will now receive instant alerts for updates and approvals.",
    "awkum-notify-enabled"
  );
  return { ok: true, permission };
}

const NOTIFY_DEDUPE_WINDOW_MS = 60_000;
const recentNotifyTags = new Map<string, number>();

function isDuplicateNotifyTag(tag?: string): boolean {
  if (!tag || typeof window === "undefined") return false;
  const now = Date.now();
  const prev = recentNotifyTags.get(tag) ?? 0;
  if (now - prev < NOTIFY_DEDUPE_WINDOW_MS) {
    return true;
  }
  recentNotifyTags.set(tag, now);
  if (recentNotifyTags.size > 100) {
    for (const [k, t] of recentNotifyTags.entries()) {
      if (now - t >= NOTIFY_DEDUPE_WINDOW_MS) recentNotifyTags.delete(k);
    }
  }
  return false;
}

export function sendBrowserNotification(
  title: string,
  body: string,
  tag?: string,
  url?: string
): void {
  if (!isBrowserNotificationSupported()) return;
  if (Notification.permission !== "granted") return;
  if (isDuplicateNotifyTag(tag)) return;

  const opts: NotificationOptions = {
    body,
    tag,
    icon: "/images/brand/cs-awkum-badge.webp",
    data: url ? { url } : undefined,
  };

  if ("serviceWorker" in navigator) {
    registerNotificationServiceWorker()
      .then((reg) => {
        if (reg && typeof reg.showNotification === "function") {
          return reg.showNotification(title, opts);
        }
        new Notification(title, opts);
        return undefined;
      })
      .catch(() => {
        try {
          new Notification(title, opts);
        } catch {
          // ignore
        }
      });
    return;
  }

  try {
    new Notification(title, opts);
  } catch {
    // ignore
  }
}

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray.buffer;
}

export async function ensureWebPushSubscription(params: {
  scope: "student" | "staff";
  regId?: string;
  phone?: string;
}): Promise<{ ok: boolean; subscribed: boolean; reason?: string }> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return { ok: false, subscribed: false, reason: "unsupported" };
  }
  if (Notification.permission !== "granted") {
    return { ok: false, subscribed: false, reason: "permission_not_granted" };
  }

  try {
    const reg = await registerNotificationServiceWorker();
    if (!reg) return { ok: false, subscribed: false, reason: "sw_failed" };

    const keyRes = await fetch("/api/push/subscribe", { cache: "no-store" });
    const keyJson = (await keyRes.json().catch(() => null)) as {
      enabled?: boolean;
      publicKey?: string | null;
    } | null;

    if (!keyJson?.enabled || !keyJson.publicKey) {
      return { ok: true, subscribed: false, reason: "vapid_not_configured" };
    }

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyJson.publicKey),
      });
    }

    const jsonSub = sub.toJSON();
    if (!jsonSub.endpoint || !jsonSub.keys?.p256dh || !jsonSub.keys?.auth) {
      return { ok: false, subscribed: false, reason: "invalid_subscription" };
    }

    const saveRes = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope: params.scope,
        regId: params.regId,
        phone: params.phone,
        subscription: {
          endpoint: jsonSub.endpoint,
          keys: {
            p256dh: jsonSub.keys.p256dh,
            auth: jsonSub.keys.auth,
          },
        },
      }),
    });

    return { ok: saveRes.ok, subscribed: saveRes.ok };
  } catch {
    return { ok: false, subscribed: false, reason: "error" };
  }
}

export function attachServiceWorkerToneListener(): () => void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return () => {};
  }
  const onMessage = (event: MessageEvent) => {
    if (event.data && event.data.type === "PUSH_RECEIVED") {
      playNotificationTone();
    }
  };
  navigator.serviceWorker.addEventListener("message", onMessage);
  return () => navigator.serviceWorker.removeEventListener("message", onMessage);
}
