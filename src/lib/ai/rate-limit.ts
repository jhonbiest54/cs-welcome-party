import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { getOptionalRedisEnv } from "@/lib/env";

export type AiRateLimitEndpoint = "chat" | "receiptScan" | "draft";

export interface AiRateLimitConfig {
  requests: number;
  windowMs: number;
  window: `${number} ${"s" | "m" | "h"}`;
}

export const AI_RATE_LIMITS: Record<AiRateLimitEndpoint, AiRateLimitConfig> = {
  chat: { requests: 20, windowMs: 60_000, window: "1 m" },
  receiptScan: { requests: 15, windowMs: 300_000, window: "5 m" },
  draft: { requests: 20, windowMs: 300_000, window: "5 m" },
};

export interface AiRateLimitResult {
  allowed: boolean;
  remaining: number;
  reset: number;
  limit: number;
}

export interface AiRateLimiterDeps {
  now?: () => number;
  redis?: Redis | null;
  useRedis?: boolean;
  useMemoryOnly?: boolean;
  env?: Record<string, string | undefined>;
}

interface InMemoryBucket {
  timestamps: number[];
  windowMs: number;
}

const MAX_IN_MEMORY_KEYS = 5_000;
const HARD_MAX_IN_MEMORY_KEYS = 50_000;

export function createAiRateLimiter(deps: AiRateLimiterDeps = {}) {
  const nowFn = deps.now ?? (() => Date.now());
  const inMemoryWindows = new Map<string, InMemoryBucket>();
  const redisLimiters: Partial<Record<AiRateLimitEndpoint, Ratelimit>> = {};
  let cachedRedis: Redis | null | undefined = deps.redis;

  function resolveRedis(): Redis | null {
    if (deps.useMemoryOnly === true || deps.useRedis === false) return null;
    if (cachedRedis !== undefined) return cachedRedis;
    const redisEnv = getOptionalRedisEnv(deps.env ?? process.env);
    if (!redisEnv) {
      cachedRedis = null;
      return null;
    }
    cachedRedis = new Redis({
      url: redisEnv.url,
      token: redisEnv.token,
    });
    return cachedRedis;
  }

  function getRedisLimiter(endpoint: AiRateLimitEndpoint): Ratelimit | null {
    if (redisLimiters[endpoint]) return redisLimiters[endpoint]!;
    const redis = resolveRedis();
    if (!redis) return null;

    const cfg = AI_RATE_LIMITS[endpoint];
    const limiter = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(cfg.requests, cfg.window),
      analytics: false,
      prefix: `awkum:rl:ai:${endpoint}`,
    });
    redisLimiters[endpoint] = limiter;
    return limiter;
  }

  function pruneInMemory(now: number) {
    if (inMemoryWindows.size <= MAX_IN_MEMORY_KEYS) return;
    for (const [bucketKey, entry] of inMemoryWindows.entries()) {
      const cutoff = now - entry.windowMs;
      const active = entry.timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        inMemoryWindows.delete(bucketKey);
      } else if (active.length !== entry.timestamps.length) {
        inMemoryWindows.set(bucketKey, {
          timestamps: active,
          windowMs: entry.windowMs,
        });
      }
    }
    if (inMemoryWindows.size > HARD_MAX_IN_MEMORY_KEYS) {
      for (const bucketKey of inMemoryWindows.keys()) {
        inMemoryWindows.delete(bucketKey);
        if (inMemoryWindows.size <= HARD_MAX_IN_MEMORY_KEYS) break;
      }
    }
  }

  function enforceInMemory(
    endpoint: AiRateLimitEndpoint,
    identifier: string
  ): AiRateLimitResult {
    const cfg = AI_RATE_LIMITS[endpoint];
    const now = nowFn();
    const cutoff = now - cfg.windowMs;
    const bucketKey = `${endpoint}:${identifier}`;

    const existing = inMemoryWindows.get(bucketKey)?.timestamps ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= cfg.requests) {
      inMemoryWindows.set(bucketKey, { timestamps: active, windowMs: cfg.windowMs });
      const oldest = active[0] ?? now;
      return {
        allowed: false,
        remaining: 0,
        reset: oldest + cfg.windowMs,
        limit: cfg.requests,
      };
    }

    active.push(now);
    inMemoryWindows.set(bucketKey, { timestamps: active, windowMs: cfg.windowMs });
    pruneInMemory(now);

    const oldest = active[0] ?? now;
    return {
      allowed: true,
      remaining: Math.max(0, cfg.requests - active.length),
      reset: oldest + cfg.windowMs,
      limit: cfg.requests,
    };
  }

  async function enforce(
    endpoint: AiRateLimitEndpoint,
    identifier: string
  ): Promise<AiRateLimitResult> {
    const safeId = identifier.trim() || "anonymous";
    const redisLimiter = getRedisLimiter(endpoint);

    if (redisLimiter) {
      try {
        const res = await redisLimiter.limit(safeId);
        return {
          allowed: res.success,
          remaining: res.remaining,
          reset: res.reset,
          limit: res.limit,
        };
      } catch {
        // Fall back to deterministic in-memory sliding window if Redis is unreachable
        return enforceInMemory(endpoint, safeId);
      }
    }

    return enforceInMemory(endpoint, safeId);
  }

  return {
    check: enforce,
    enforce,
  };
}

const defaultAiRateLimiter = createAiRateLimiter();

export async function enforceAiRateLimit(
  endpoint: AiRateLimitEndpoint,
  userId: string
): Promise<AiRateLimitResult> {
  return defaultAiRateLimiter.check(endpoint, userId);
}
