import "server-only";
import { z } from "zod";
import type {
  AiCompletionRequest,
  AiCompletionResult,
  AiProviderName,
} from "@/lib/ai/types";

function normalizeOptionalString(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

const aiEnvSchema = z.object({
  GEMINI_API_KEYS: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  AI_GEMINI_MODEL: z.string().optional(),
  AI_GEMINI_VISION_MODEL: z.string().optional(),
  AI_OPENROUTER_MODEL: z.string().optional(),
  AI_OPENROUTER_VISION_MODEL: z.string().optional(),
  AI_GROQ_MODEL: z.string().optional(),
  AI_GROQ_VISION_MODEL: z.string().optional(),
});

export type AiEnv = z.infer<typeof aiEnvSchema>;

export function parseAiKeyList(raw: string | undefined): string[] {
  if (typeof raw !== "string") return [];
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function getAiEnv(source: Record<string, string | undefined> = process.env): AiEnv {
  return aiEnvSchema.parse({
    GEMINI_API_KEYS: normalizeOptionalString(source.GEMINI_API_KEYS),
    OPENROUTER_API_KEY: normalizeOptionalString(source.OPENROUTER_API_KEY),
    GROQ_API_KEY: normalizeOptionalString(source.GROQ_API_KEY),
    AI_GEMINI_MODEL: normalizeOptionalString(source.AI_GEMINI_MODEL),
    AI_GEMINI_VISION_MODEL: normalizeOptionalString(source.AI_GEMINI_VISION_MODEL),
    AI_OPENROUTER_MODEL: normalizeOptionalString(source.AI_OPENROUTER_MODEL),
    AI_OPENROUTER_VISION_MODEL: normalizeOptionalString(source.AI_OPENROUTER_VISION_MODEL),
    AI_GROQ_MODEL: normalizeOptionalString(source.AI_GROQ_MODEL),
    AI_GROQ_VISION_MODEL: normalizeOptionalString(source.AI_GROQ_VISION_MODEL),
  });
}

export const AI_DEFAULT_MODELS = {
  gemini: {
    text: "gemini-2.5-flash",
    vision: "gemini-3-flash-preview",
  },
  openrouter: {
    text: "openrouter/free",
    vision: "google/gemma-4-26b-a4b-it:free",
  },
  groq: {
    text: "openai/gpt-oss-120b",
    vision: "meta-llama/llama-4-scout-17b-16e-instruct",
  },
} as const;

const VISION_MODEL_FALLBACKS: Record<AiProviderName, readonly string[]> = {
  gemini: ["gemini-3-flash-preview", "gemini-2.5-flash", "gemma-4-26b-a4b-it"],
  openrouter: ["google/gemma-4-26b-a4b-it:free", "google/gemma-4-31b-it:free"],
  groq: ["meta-llama/llama-4-scout-17b-16e-instruct"],
};

export interface AiCooldownConfig {
  rateLimit: number;
  auth: number;
  transient: number;
}

export const DEFAULT_AI_COOLDOWNS_MS: AiCooldownConfig = {
  rateLimit: 60_000,
  auth: 300_000,
  transient: 30_000,
};

export const DEFAULT_TEXT_TIMEOUT_MS = 4_000;
export const DEFAULT_VISION_TIMEOUT_MS = 20_000;

const BLOCKED_FINISH_REASONS = new Set([
  "SAFETY",
  "RECITATION",
  "PROHIBITED_CONTENT",
  "CONTENT_FILTER",
]);

export type AiRouterErrorCode = "AI_NOT_CONFIGURED" | "AI_UNAVAILABLE";

export class AiRouterError extends Error {
  readonly status: 503;
  readonly code: AiRouterErrorCode;

  constructor(
    message: string,
    options?: {
      status?: 503;
      code?: AiRouterErrorCode;
    }
  ) {
    super(message);
    this.name = "AiRouterError";
    this.status = options?.status ?? 503;
    this.code = options?.code ?? "AI_UNAVAILABLE";
  }
}

export interface AiRouterDeps {
  fetch?: typeof fetch;
  now?: () => number;
  env?: Record<string, string | undefined>;
  cooldownsMs?: Partial<AiCooldownConfig>;
}

interface ProviderCandidate {
  provider: AiProviderName;
  keyId: string;
  apiKey: string;
  model: string;
}

type AttemptOutcome =
  | { kind: "success"; text: string }
  | { kind: "retry_without_json" }
  | { kind: "fail"; cooldownMs: number | null; scope?: "key" | "model" };

function resolveModels(env: ReturnType<typeof getAiEnv>, hasImage: boolean) {
  return {
    gemini: hasImage
      ? env.AI_GEMINI_VISION_MODEL ?? AI_DEFAULT_MODELS.gemini.vision
      : env.AI_GEMINI_MODEL ?? AI_DEFAULT_MODELS.gemini.text,
    openrouter: hasImage
      ? env.AI_OPENROUTER_VISION_MODEL ?? AI_DEFAULT_MODELS.openrouter.vision
      : env.AI_OPENROUTER_MODEL ?? AI_DEFAULT_MODELS.openrouter.text,
    groq: hasImage
      ? env.AI_GROQ_VISION_MODEL ?? AI_DEFAULT_MODELS.groq.vision
      : env.AI_GROQ_MODEL ?? AI_DEFAULT_MODELS.groq.text,
  };
}

function buildGeminiPayload(
  req: AiCompletionRequest,
  useJsonMode: boolean,
  model?: string
) {
  const isGemma = Boolean(model && model.toLowerCase().startsWith("gemma"));
  const contents: Array<{
    role: "user" | "model";
    parts: Array<
      | { text: string }
      | { inlineData: { mimeType: string; data: string } }
    >;
  }> = req.messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  if (req.image) {
    const inlinePart = {
      inlineData: {
        mimeType: req.image.mimeType,
        data: req.image.base64,
      },
    };
    let lastUserIndex = -1;
    for (let i = contents.length - 1; i >= 0; i--) {
      if (contents[i].role === "user") {
        lastUserIndex = i;
        break;
      }
    }
    if (lastUserIndex >= 0) {
      contents[lastUserIndex].parts.push(inlinePart);
    } else {
      contents.push({ role: "user", parts: [inlinePart] });
    }
  }

  if (isGemma && req.systemPrompt.trim()) {
    const firstUser = contents.find((c) => c.role === "user");
    if (firstUser) {
      firstUser.parts.unshift({ text: `${req.systemPrompt}\n\n` });
    } else {
      contents.unshift({ role: "user", parts: [{ text: req.systemPrompt }] });
    }
  }

  const generationConfig: Record<string, unknown> = {
    temperature: req.temperature ?? 0.2,
    maxOutputTokens: req.maxOutputTokens ?? 1024,
  };
  if (!isGemma) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
    if (useJsonMode) {
      generationConfig.responseMimeType = "application/json";
    }
  }

  if (isGemma) {
    return {
      contents,
      generationConfig,
    };
  }

  return {
    systemInstruction: {
      parts: [{ text: req.systemPrompt }],
    },
    contents,
    generationConfig,
  };
}

function buildOpenAiCompatiblePayload(
  req: AiCompletionRequest,
  model: string,
  useJsonMode: boolean
) {
  let lastUserIndex = -1;
  for (let i = req.messages.length - 1; i >= 0; i--) {
    if (req.messages[i].role === "user") {
      lastUserIndex = i;
      break;
    }
  }

  const messages: Array<{
    role: "system" | "user" | "assistant";
    content:
      | string
      | Array<
          | { type: "text"; text: string }
          | { type: "image_url"; image_url: { url: string } }
        >;
  }> = [{ role: "system", content: req.systemPrompt }];

  for (let i = 0; i < req.messages.length; i++) {
    const m = req.messages[i];
    if (req.image && i === lastUserIndex) {
      messages.push({
        role: m.role,
        content: [
          { type: "text", text: m.content },
          {
            type: "image_url",
            image_url: {
              url: `data:${req.image.mimeType};base64,${req.image.base64}`,
            },
          },
        ],
      });
    } else {
      messages.push({ role: m.role, content: m.content });
    }
  }

  if (req.image && lastUserIndex === -1) {
    messages.push({
      role: "user",
      content: [
        {
          type: "image_url",
          image_url: {
            url: `data:${req.image.mimeType};base64,${req.image.base64}`,
          },
        },
      ],
    });
  }

  const payload: Record<string, unknown> = {
    model,
    messages,
    temperature: req.temperature ?? 0.2,
    max_tokens: req.maxOutputTokens ?? 1024,
  };

  if (useJsonMode) {
    payload.response_format = { type: "json_object" };
  }

  return payload;
}

function extractGeminiText(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const promptFeedback = record.promptFeedback as Record<string, unknown> | undefined;
  if (promptFeedback && typeof promptFeedback.blockReason === "string" && promptFeedback.blockReason.length > 0) {
    return null;
  }

  const candidates = record.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;

  const first = candidates[0] as Record<string, unknown> | undefined;
  if (!first || typeof first !== "object") return null;

  const finishReason =
    typeof first.finishReason === "string" ? first.finishReason.toUpperCase() : "";
  if (BLOCKED_FINISH_REASONS.has(finishReason)) {
    return null;
  }

  const content = first.content as Record<string, unknown> | undefined;
  const parts = content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) return null;

  const joined = parts
    .map((part) => {
      if (part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string") {
        return (part as Record<string, unknown>).text as string;
      }
      return "";
    })
    .join("")
    .trim();

  return joined.length > 0 ? joined : null;
}

function extractOpenAiCompatibleText(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const choices = record.choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;

  const first = choices[0] as Record<string, unknown> | undefined;
  if (!first || typeof first !== "object") return null;

  const finishReason =
    typeof first.finish_reason === "string" ? first.finish_reason.toUpperCase() : "";
  if (BLOCKED_FINISH_REASONS.has(finishReason)) {
    return null;
  }

  const message = first.message as Record<string, unknown> | undefined;
  if (!message || typeof message !== "object") return null;

  const content = message.content;
  if (typeof content === "string") {
    const trimmed = content.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  if (Array.isArray(content)) {
    const joined = content
      .map((item) => {
        if (item && typeof item === "object" && typeof (item as Record<string, unknown>).text === "string") {
          return (item as Record<string, unknown>).text as string;
        }
        return "";
      })
      .join("")
      .trim();
    return joined.length > 0 ? joined : null;
  }

  return null;
}

export function createAiRouter(deps: AiRouterDeps = {}) {
  const fetchFn = deps.fetch ?? fetch;
  const nowFn = deps.now ?? (() => Date.now());
  const cooldownsMs: AiCooldownConfig = {
    rateLimit: deps.cooldownsMs?.rateLimit ?? DEFAULT_AI_COOLDOWNS_MS.rateLimit,
    auth: deps.cooldownsMs?.auth ?? DEFAULT_AI_COOLDOWNS_MS.auth,
    transient: deps.cooldownsMs?.transient ?? DEFAULT_AI_COOLDOWNS_MS.transient,
  };

  const cooldowns = new Map<string, number>();
  let geminiCursor = 0;

  function isInCooldown(keyId: string, now: number): boolean {
    const until = cooldowns.get(keyId);
    if (until === undefined) return false;
    if (until > now) return true;
    cooldowns.delete(keyId);
    return false;
  }

  function setCooldown(keyId: string, durationMs: number | null, now: number) {
    if (durationMs !== null && durationMs > 0) {
      cooldowns.set(keyId, now + durationMs);
    }
  }

  async function invokeCandidate(
    candidate: ProviderCandidate,
    req: AiCompletionRequest,
    useJsonMode: boolean,
    canRetryJsonFallback: boolean,
    timeoutMs: number
  ): Promise<AttemptOutcome> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error("AI request timed out"));
    }, timeoutMs);

    try {
      let url: string;
      let headers: Record<string, string>;
      let body: unknown;

      if (candidate.provider === "gemini") {
        url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          candidate.model
        )}:generateContent`;
        headers = {
          "Content-Type": "application/json",
          "x-goog-api-key": candidate.apiKey,
        };
        body = buildGeminiPayload(req, useJsonMode, candidate.model);
      } else if (candidate.provider === "openrouter") {
        url = "https://openrouter.ai/api/v1/chat/completions";
        headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${candidate.apiKey}`,
          "X-Title": "AWKUM CS Portal",
        };
        body = buildOpenAiCompatiblePayload(req, candidate.model, useJsonMode);
      } else {
        url = "https://api.groq.com/openai/v1/chat/completions";
        headers = {
          "Content-Type": "application/json",
          Authorization: `Bearer ${candidate.apiKey}`,
        };
        body = buildOpenAiCompatiblePayload(req, candidate.model, useJsonMode);
      }

      const res = await fetchFn(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        // Consume/cancel body safely without leaking upstream content
        await res.body?.cancel?.().catch(() => {});

        if (res.status === 429) {
          return { kind: "fail", cooldownMs: cooldownsMs.rateLimit, scope: "key" };
        }
        if (res.status === 404) {
          return { kind: "fail", cooldownMs: cooldownsMs.auth, scope: "model" };
        }
        if (res.status === 401 || res.status === 402 || res.status === 403) {
          return { kind: "fail", cooldownMs: cooldownsMs.auth, scope: "key" };
        }
        if (res.status === 400 || res.status === 422) {
          if (useJsonMode && canRetryJsonFallback) {
            return { kind: "retry_without_json" };
          }
          return { kind: "fail", cooldownMs: null };
        }
        return { kind: "fail", cooldownMs: cooldownsMs.transient };
      }

      const data = await res.json().catch(() => null);
      const text =
        candidate.provider === "gemini"
          ? extractGeminiText(data)
          : extractOpenAiCompatibleText(data);

      if (!text) {
        return { kind: "fail", cooldownMs: cooldownsMs.transient };
      }

      return { kind: "success", text };
    } catch {
      return { kind: "fail", cooldownMs: cooldownsMs.transient };
    } finally {
      clearTimeout(timer);
    }
  }

  async function callAi(req: AiCompletionRequest): Promise<AiCompletionResult> {
    const env = getAiEnv(deps.env ?? process.env);
    const geminiKeys = parseAiKeyList(env.GEMINI_API_KEYS);
    const openrouterKeys = parseAiKeyList(env.OPENROUTER_API_KEY);
    const groqKeys = parseAiKeyList(env.GROQ_API_KEY);

    if (geminiKeys.length + openrouterKeys.length + groqKeys.length === 0) {
      throw new AiRouterError("AI assistant is not configured on this server.", {
        status: 503,
        code: "AI_NOT_CONFIGURED",
      });
    }

    const models = resolveModels(env, Boolean(req.image));
    const timeoutMs =
      typeof req.timeoutMs === "number" && Number.isFinite(req.timeoutMs) && req.timeoutMs > 0
        ? req.timeoutMs
        : req.image
          ? DEFAULT_VISION_TIMEOUT_MS
          : DEFAULT_TEXT_TIMEOUT_MS;

    const candidates: ProviderCandidate[] = [];
    const order =
      req.providerOrder && req.providerOrder.length > 0
        ? req.providerOrder
        : (["gemini", "openrouter", "groq"] as const);

    const dedupeModels = (primary: string, fallbacks: readonly string[]) => {
      if (!req.image) return [primary];
      const out = [primary];
      for (const m of fallbacks) {
        if (!out.includes(m)) out.push(m);
      }
      return out;
    };

    const geminiModels = dedupeModels(models.gemini, VISION_MODEL_FALLBACKS.gemini);
    const openrouterModels = dedupeModels(
      models.openrouter,
      VISION_MODEL_FALLBACKS.openrouter
    );
    const groqModels = dedupeModels(models.groq, VISION_MODEL_FALLBACKS.groq);

    for (const provider of order) {
      if (provider === "gemini" && geminiKeys.length > 0) {
        const start = geminiCursor % geminiKeys.length;
        for (const modelName of geminiModels) {
          for (let offset = 0; offset < geminiKeys.length; offset++) {
            const idx = (start + offset) % geminiKeys.length;
            candidates.push({
              provider: "gemini",
              keyId: `gemini:${idx}`,
              apiKey: geminiKeys[idx],
              model: modelName,
            });
          }
        }
      } else if (provider === "openrouter") {
        for (const modelName of openrouterModels) {
          for (let idx = 0; idx < openrouterKeys.length; idx++) {
            candidates.push({
              provider: "openrouter",
              keyId: `openrouter:${idx}`,
              apiKey: openrouterKeys[idx],
              model: modelName,
            });
          }
        }
      } else if (provider === "groq") {
        for (const modelName of groqModels) {
          for (let idx = 0; idx < groqKeys.length; idx++) {
            candidates.push({
              provider: "groq",
              keyId: `groq:${idx}`,
              apiKey: groqKeys[idx],
              model: modelName,
            });
          }
        }
      }
    }

    let attempts = 0;
    const providerFailures: Record<AiProviderName, number> = {
      gemini: 0,
      openrouter: 0,
      groq: 0,
    };
    const keyCounts: Record<AiProviderName, number> = {
      gemini: geminiKeys.length,
      openrouter: openrouterKeys.length,
      groq: groqKeys.length,
    };

    for (const candidate of candidates) {
      const maxProviderFailures = req.image
        ? Math.max(6, keyCounts[candidate.provider] * 2)
        : Math.max(2, keyCounts[candidate.provider]);
      if (providerFailures[candidate.provider] >= maxProviderFailures) {
        continue;
      }

      const now = nowFn();
      if (
        isInCooldown(candidate.keyId, now) ||
        isInCooldown(`${candidate.keyId}:${candidate.model}`, now)
      ) {
        continue;
      }

      if (candidate.provider === "gemini" && geminiKeys.length > 0) {
        const idx = Number(candidate.keyId.split(":")[1] ?? "0");
        geminiCursor = (idx + 1) % geminiKeys.length;
      }

      const wantJson = Boolean(req.jsonMode);
      attempts += 1;
      let outcome = await invokeCandidate(candidate, req, wantJson, wantJson, timeoutMs);

      if (outcome.kind === "retry_without_json") {
        attempts += 1;
        outcome = await invokeCandidate(candidate, req, false, false, timeoutMs);
      }

      if (outcome.kind === "success") {
        return {
          text: outcome.text,
          provider: candidate.provider,
          model: candidate.model,
          attempts,
        };
      }

      if (outcome.kind === "fail") {
        if (outcome.scope !== "model") {
          providerFailures[candidate.provider] += 1;
        }
        const cooldownTarget =
          outcome.scope === "model"
            ? `${candidate.keyId}:${candidate.model}`
            : candidate.keyId;
        setCooldown(cooldownTarget, outcome.cooldownMs, nowFn());
      }
    }

    throw new AiRouterError(
      "AI service is temporarily unavailable. Please try again in a moment.",
      {
        status: 503,
        code: "AI_UNAVAILABLE",
      }
    );
  }

  return {
    complete: callAi,
    callAi,
    getState() {
      return {
        geminiCursor,
        cooldownCount: cooldowns.size,
      };
    },
  };
}

const defaultRouter = createAiRouter();

export async function callAi(req: AiCompletionRequest): Promise<AiCompletionResult> {
  return defaultRouter.complete(req);
}
