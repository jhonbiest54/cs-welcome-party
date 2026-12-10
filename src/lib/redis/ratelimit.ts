import "server-only";
import crypto from "crypto";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { getServerEnv } from "@/lib/env";

let redisInstance: Redis | null = null;

export function getRedisClient() {
  if (redisInstance) return redisInstance;
  const { UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN } = getServerEnv();
  redisInstance = new Redis({
    url: UPSTASH_REDIS_REST_URL,
    token: UPSTASH_REDIS_REST_TOKEN,
  });
  return redisInstance;
}

type LimiterKey =
  | "login"
  | "register"
  | "status"
  | "recover"
  | "scan"
  | "crRegister"
  | "uploadUrl"
  | "publicGet"
  | "changePassword"
  | "push";

const limiters: Partial<Record<LimiterKey, Ratelimit>> = {};

function getLimiter(key: LimiterKey): Ratelimit {
  if (limiters[key]) return limiters[key]!;
  const redis = getRedisClient();

  const configs: Record<LimiterKey, { requests: number; window: `${number} ${"s" | "m" | "h"}` }> = {
    login: { requests: 10, window: "5 m" },
    register: { requests: 8, window: "15 m" },
    status: { requests: 20, window: "5 m" },
    recover: { requests: 5, window: "15 m" },
    scan: { requests: 180, window: "1 m" },
    crRegister: { requests: 30, window: "1 h" },
    uploadUrl: { requests: 15, window: "10 m" },
    publicGet: { requests: 60, window: "1 m" },
    changePassword: { requests: 5, window: "10 m" },
    push: { requests: 20, window: "5 m" },
  };

  const cfg = configs[key];
  const limiter = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(cfg.requests, cfg.window),
    analytics: false,
    prefix: `awkum:rl:${key}`,
  });

  limiters[key] = limiter;
  return limiter;
}

export async function enforceRateLimit(key: LimiterKey, identifier: string) {
  const limiter = getLimiter(key);
  const result = await limiter.limit(identifier);
  return {
    allowed: result.success,
    remaining: result.remaining,
    reset: result.reset,
    limit: result.limit,
  };
}

export function getClientIpFromHeaders(headers: Headers): string | null {
  return (
    headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("cf-connecting-ip")?.trim() ||
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    null
  );
}

export function hashClientIp(ip: string | null): string {
  const raw = ip?.split(",")[0]?.trim() || "unknown";
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 32);
}
