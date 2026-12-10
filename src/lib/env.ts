import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url("NEXT_PUBLIC_SUPABASE_URL must be a valid URL"),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(10, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
});

export function getPublicEnv() {
  return publicEnvSchema.parse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
}

const serverEnvSchema = publicEnvSchema.extend({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(10, "SUPABASE_SERVICE_ROLE_KEY is required"),
  PASS_SECRET: z.string().min(32, "PASS_SECRET must be at least 32 characters"),
  UPSTASH_REDIS_REST_URL: z.string().url("UPSTASH_REDIS_REST_URL must be a valid URL"),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(10, "UPSTASH_REDIS_REST_TOKEN is required"),
  CRON_SECRET: z.string().min(16).optional(),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().optional(),
});

export function getServerEnv() {
  return serverEnvSchema.parse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    PASS_SECRET: process.env.PASS_SECRET,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    CRON_SECRET: process.env.CRON_SECRET,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY,
  });
}

function normalizeOptionalString(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function getOptionalRedisEnv(
  source: Record<string, string | undefined> = process.env
): { url: string; token: string } | null {
  const url = normalizeOptionalString(source.UPSTASH_REDIS_REST_URL);
  const token = normalizeOptionalString(source.UPSTASH_REDIS_REST_TOKEN);
  if (!url || !token) return null;
  const parsed = z
    .object({
      url: z.string().url(),
      token: z.string().min(10),
    })
    .safeParse({ url, token });
  return parsed.success ? parsed.data : null;
}

export function getOptionalVapidEnv(
  source: Record<string, string | undefined> = process.env
): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = normalizeOptionalString(source.NEXT_PUBLIC_VAPID_PUBLIC_KEY);
  const privateKey = normalizeOptionalString(source.VAPID_PRIVATE_KEY);
  if (!publicKey || !privateKey) return null;
  const subject =
    normalizeOptionalString(source.VAPID_SUBJECT) ?? "mailto:admin@awkum.edu.pk";
  return { publicKey, privateKey, subject };
}
