"use client";

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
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

  setBrowserNotificationPref(storageKey, true);
  sendBrowserNotification(
    "Notifications Active",
    "You will now receive instant alerts for updates and approvals.",
    "awkum-notify-enabled"
  );
  return { ok: true, permission };
}

export function sendBrowserNotification(
  title: string,
  body: string,
  tag?: string
): void {
  if (!isBrowserNotificationSupported()) return;
  if (Notification.permission !== "granted") return;
  try {
    new Notification(title, {
      body,
      tag,
      icon: "/images/brand/cs-awkum-badge.webp",
    });
  } catch {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready
        .then((reg) =>
          reg.showNotification(title, {
            body,
            tag,
            icon: "/images/brand/cs-awkum-badge.webp",
          })
        )
        .catch(() => undefined);
    }
  }
}
