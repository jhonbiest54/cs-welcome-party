import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const ACTION_NAME = "CR_CREDENTIAL_SNAPSHOT";

function getVaultKey(): Buffer {
  const secret =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.QR_HMAC_SECRET ||
    "fallback-dev-only-key";
  return createHash("sha256").update(`vault:${secret}`).digest();
}

function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getVaultKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

function decryptSecret(payload: string): string | null {
  try {
    const parts = payload.split(":");
    if (parts.length !== 4 || parts[0] !== "v1") return null;
    const iv = Buffer.from(parts[1], "base64");
    const tag = Buffer.from(parts[2], "base64");
    const encrypted = Buffer.from(parts[3], "base64");
    const decipher = createDecipheriv("aes-256-gcm", getVaultKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

export async function recordStaffPasswordSnapshot(
  targetUserId: string,
  plainPassword: string,
  actorStaffId: string
): Promise<void> {
  const admin = createSupabaseAdminClient();
  await admin.from("audit_log").insert({
    staff_id: actorStaffId,
    action: ACTION_NAME,
    target_id: targetUserId,
    meta: { enc: encryptSecret(plainPassword) },
  });
}

export async function getLatestStaffPasswordsMap(): Promise<
  Record<string, string>
> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("audit_log")
    .select("target_id, meta")
    .eq("action", ACTION_NAME)
    .order("at", { ascending: false })
    .limit(500);

  const map: Record<string, string> = {};
  for (const row of data ?? []) {
    if (!row.target_id || map[row.target_id]) continue;
    const enc = (row.meta as { enc?: unknown } | null)?.enc;
    if (typeof enc === "string") {
      const plain = decryptSecret(enc);
      if (plain !== null) {
        map[row.target_id] = plain;
      }
    }
  }
  return map;
}
