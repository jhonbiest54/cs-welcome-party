import webpush from "web-push";
import { getOptionalVapidEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export interface PushNotificationPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

interface StoredPushRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

let vapidConfigured = false;

function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true;
  const vapid = getOptionalVapidEnv();
  if (!vapid) return false;
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  vapidConfigured = true;
  return true;
}

async function deliverToSubscriptions(
  rows: StoredPushRow[],
  payload: PushNotificationPayload
): Promise<{ sent: number; removed: number }> {
  if (rows.length === 0 || !ensureVapidConfigured()) {
    return { sent: 0, removed: 0 };
  }

  const admin = createSupabaseAdminClient();
  const bodyStr = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url ?? "/status",
    tag: payload.tag ?? "awkum-cs-party-update",
  });

  const staleIds: string[] = [];
  let sent = 0;

  for (let i = 0; i < rows.length; i += 20) {
    const chunk = rows.slice(i, i + 20);
    await Promise.all(
      chunk.map(async (row) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: row.endpoint,
              keys: {
                p256dh: row.p256dh,
                auth: row.auth,
              },
            },
            bodyStr,
            { TTL: 86_400 }
          );
          sent += 1;
        } catch (err: unknown) {
          const statusCode =
            typeof err === "object" && err !== null && "statusCode" in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            staleIds.push(row.id);
          }
        }
      })
    );
  }

  if (staleIds.length > 0) {
    await admin.from("push_subscriptions").delete().in("id", staleIds);
  }

  return { sent, removed: staleIds.length };
}

export async function sendPushToRegistrations(
  registrationIds: string[],
  payload: PushNotificationPayload
) {
  if (registrationIds.length === 0 || !ensureVapidConfigured()) return;
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("scope", "student")
    .in("registration_id", registrationIds);

  await deliverToSubscriptions((data ?? []) as StoredPushRow[], payload);
}

export async function sendPushToAllStudents(payload: PushNotificationPayload) {
  if (!ensureVapidConfigured()) return;
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("scope", "student");

  await deliverToSubscriptions((data ?? []) as StoredPushRow[], payload);
}

export async function sendPushToAllStaff(payload: PushNotificationPayload) {
  if (!ensureVapidConfigured()) return;
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("scope", "staff");

  await deliverToSubscriptions((data ?? []) as StoredPushRow[], payload);
}
