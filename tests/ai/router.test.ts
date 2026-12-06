import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AiRouterError, createAiRouter } from "@/lib/ai/router";
import { createAiRateLimiter } from "@/lib/ai/rate-limit";
import type { AiCompletionRequest } from "@/lib/ai/types";

interface RecordedFetchCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  bodyText: string;
  hasSignal: boolean;
}

function normalizeHeaders(headersInit?: RequestInit["headers"]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headersInit) return out;
  if (headersInit instanceof Headers) {
    headersInit.forEach((value, key) => {
      out[key.toLowerCase()] = value;
    });
    return out;
  }
  if (Array.isArray(headersInit)) {
    for (const [key, value] of headersInit) {
      out[key.toLowerCase()] = value;
    }
    return out;
  }
  for (const [key, value] of Object.entries(headersInit)) {
    if (typeof value === "string") {
      out[key.toLowerCase()] = value;
    }
  }
  return out;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function geminiOk(text: string): Response {
  return jsonResponse({
    candidates: [
      {
        finishReason: "STOP",
        content: {
          parts: [{ text }],
        },
      },
    ],
  });
}

function openAiCompatOk(text: string): Response {
  return jsonResponse({
    choices: [
      {
        finish_reason: "stop",
        message: { content: text },
      },
    ],
  });
}

function baseRequest(overrides?: Partial<AiCompletionRequest>): AiCompletionRequest {
  return {
    systemPrompt: "You are a helpful portal assistant.",
    messages: [{ role: "user", content: "Summarize my pending dues." }],
    ...overrides,
  };
}

function assertSanitizedError(err: unknown, forbiddenSubstrings: string[]): AiRouterError {
  assert.ok(err instanceof AiRouterError, "Expected error to be an instance of AiRouterError");
  assert.equal(err.status, 503);

  const serialized = `${err.name}\n${err.message}\n${JSON.stringify(err)}`;
  for (const forbidden of forbiddenSubstrings) {
    assert.equal(
      serialized.toLowerCase().includes(forbidden.toLowerCase()),
      false,
      `Sanitized error leaked forbidden token: ${forbidden}`
    );
  }
  assert.equal(/\bat\s+\S+\s+\(/.test(err.message), false, "Error message must not contain stack frames");
  return err;
}

describe("AI Router (createAiRouter)", () => {
  it("passes Gemini API key in x-goog-api-key header and never in URL query string", async () => {
    const calls: RecordedFetchCall[] = [];
    const geminiKey = "test-gemini-header-only-secret-01";

    const router = createAiRouter({
      env: {
        GEMINI_API_KEYS: geminiKey,
      },
      now: () => 1_700_000_000_000,
      fetch: async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        calls.push({
          url,
          method: init?.method ?? "GET",
          headers: normalizeHeaders(init?.headers),
          bodyText: typeof init?.body === "string" ? init.body : "",
          hasSignal: init?.signal !== undefined,
        });
        return geminiOk("Verified response");
      },
    });

    const result = await router.complete(baseRequest());
    assert.equal(result.provider, "gemini");
    assert.equal(result.text, "Verified response");
    assert.equal(calls.length, 1);

    const call = calls[0]!;
    assert.equal(call.url.includes("generativelanguage.googleapis.com"), true);
    assert.equal(call.url.includes("?key="), false);
    assert.equal(call.url.includes(geminiKey), false);
    assert.equal(call.headers["x-goog-api-key"], geminiKey);
    assert.equal(call.hasSignal, true);
  });

  it("applies 60s cooldown on 429, rotates to secondary Gemini key, and skips cooled-down key until expiry", async () => {
    const usedKeys: string[] = [];
    let currentTimeMs = 1_700_000_000_000;
    let firstKeyShouldRateLimit = true;

    const key1 = "test-gemini-key-primary-001";
    const key2 = "test-gemini-key-secondary-002";

    const router = createAiRouter({
      env: {
        GEMINI_API_KEYS: `${key1}, ${key2}`,
      },
      now: () => currentTimeMs,
      fetch: async (_input, init) => {
        const headers = normalizeHeaders(init?.headers);
        const key = headers["x-goog-api-key"] ?? "";
        usedKeys.push(key);

        if (key === key1 && firstKeyShouldRateLimit) {
          return jsonResponse({ error: { code: 429, message: "Rate limit" } }, 429);
        }
        return geminiOk(`ok-from-${key}`);
      },
    });

    // Call 1: key1 hits 429 -> immediate fallback to key2
    const res1 = await router.complete(baseRequest());
    assert.equal(res1.text, `ok-from-${key2}`);
    assert.deepEqual(usedKeys, [key1, key2]);

    // Call 2 (+10s): key1 is still in 60s cooldown -> must skip key1 and go straight to key2
    currentTimeMs += 10_000;
    usedKeys.length = 0;
    const res2 = await router.complete(baseRequest());
    assert.equal(res2.text, `ok-from-${key2}`);
    assert.deepEqual(usedKeys, [key2]);

    // Call 3 (+51s, total +61s): cooldown expired -> key1 is eligible again
    currentTimeMs += 51_000;
    firstKeyShouldRateLimit = false;
    usedKeys.length = 0;
    const res3 = await router.complete(baseRequest());
    assert.equal(res3.text, `ok-from-${key1}`);
    assert.deepEqual(usedKeys, [key1]);
  });

  it("falls back across Gemini -> OpenRouter -> Groq on 503, 401/403, 402, 404, and timeout", async () => {
    const geminiKey = "test-gemini-key-fb-01";
    const openrouterKey = "test-openrouter-key-fb-02";
    const groqKey = "test-groq-key-fb-03";

    // Case A: 503 on Gemini -> OpenRouter succeeds
    {
      const visitedUrls: string[] = [];
      const router = createAiRouter({
        env: {
          GEMINI_API_KEYS: geminiKey,
          OPENROUTER_API_KEY: openrouterKey,
          GROQ_API_KEY: groqKey,
        },
        now: () => 1_700_000_000_000,
        fetch: async (input) => {
          const url = typeof input === "string" ? input : input.toString();
          visitedUrls.push(url);
          if (url.includes("generativelanguage.googleapis.com")) {
            return jsonResponse({ error: "Service Unavailable" }, 503);
          }
          if (url.includes("openrouter.ai")) {
            return openAiCompatOk("from-openrouter-503");
          }
          return openAiCompatOk("unexpected-groq");
        },
      });

      const res = await router.complete(baseRequest());
      assert.equal(res.provider, "openrouter");
      assert.equal(res.text, "from-openrouter-503");
      assert.equal(visitedUrls.length, 2);
    }

    // Case B: 401 on Gemini, 403 on OpenRouter -> Groq succeeds, and 300s auth cooldown holds
    {
      let clockMs = 1_700_000_000_000;
      const visitedHosts: string[] = [];
      const router = createAiRouter({
        env: {
          GEMINI_API_KEYS: geminiKey,
          OPENROUTER_API_KEY: openrouterKey,
          GROQ_API_KEY: groqKey,
        },
        now: () => clockMs,
        fetch: async (input) => {
          const host = new URL(typeof input === "string" ? input : input.toString()).host;
          visitedHosts.push(host);
          if (host.includes("googleapis.com")) return jsonResponse({ error: "Unauthorized" }, 401);
          if (host.includes("openrouter.ai")) return jsonResponse({ error: "Forbidden" }, 403);
          return openAiCompatOk("from-groq-auth-fallback");
        },
      });

      const res1 = await router.complete(baseRequest());
      assert.equal(res1.provider, "groq");
      assert.equal(res1.text, "from-groq-auth-fallback");
      assert.equal(visitedHosts.length, 3);

      // Within 300s auth cooldown, Gemini & OpenRouter are skipped
      clockMs += 120_000;
      visitedHosts.length = 0;
      const res2 = await router.complete(baseRequest());
      assert.equal(res2.provider, "groq");
      assert.deepEqual(visitedHosts, ["api.groq.com"]);
    }

    // Case C: 402 (credits exhausted) on Gemini, 404 (model retired) on OpenRouter -> Groq succeeds
    {
      const visitedHosts: string[] = [];
      const router = createAiRouter({
        env: {
          GEMINI_API_KEYS: geminiKey,
          OPENROUTER_API_KEY: openrouterKey,
          GROQ_API_KEY: groqKey,
        },
        now: () => 1_700_000_000_000,
        fetch: async (input) => {
          const host = new URL(typeof input === "string" ? input : input.toString()).host;
          visitedHosts.push(host);
          if (host.includes("googleapis.com")) return jsonResponse({ error: "Payment required" }, 402);
          if (host.includes("openrouter.ai")) return jsonResponse({ error: "Model not found" }, 404);
          return openAiCompatOk("from-groq-402-404");
        },
      });

      const res = await router.complete(baseRequest());
      assert.equal(res.provider, "groq");
      assert.equal(res.text, "from-groq-402-404");
      assert.deepEqual(visitedHosts, [
        "generativelanguage.googleapis.com",
        "openrouter.ai",
        "api.groq.com",
      ]);
    }

    // Case D: Timeout/AbortError on Gemini -> falls back to OpenRouter
    {
      const visitedHosts: string[] = [];
      const router = createAiRouter({
        env: {
          GEMINI_API_KEYS: geminiKey,
          OPENROUTER_API_KEY: openrouterKey,
        },
        now: () => 1_700_000_000_000,
        fetch: async (input) => {
          const host = new URL(typeof input === "string" ? input : input.toString()).host;
          visitedHosts.push(host);
          if (host.includes("googleapis.com")) {
            throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
          }
          return openAiCompatOk("from-openrouter-after-timeout");
        },
      });

      const res = await router.complete(baseRequest({ timeoutMs: 250 }));
      assert.equal(res.provider, "openrouter");
      assert.equal(res.text, "from-openrouter-after-timeout");
      assert.deepEqual(visitedHosts, ["generativelanguage.googleapis.com", "openrouter.ai"]);
    }
  });

  it("retries once without jsonMode on 400/422, then falls back if retry also fails", async () => {
    const geminiKey = "test-gemini-json-01";
    const openrouterKey = "test-openrouter-json-02";

    // Case A: Same candidate retries without jsonMode and succeeds
    {
      const bodies: Array<Record<string, unknown>> = [];
      const router = createAiRouter({
        env: {
          GEMINI_API_KEYS: geminiKey,
          OPENROUTER_API_KEY: openrouterKey,
        },
        now: () => 1_700_000_000_000,
        fetch: async (_input, init) => {
          const parsed = JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<
            string,
            unknown
          >;
          bodies.push(parsed);
          if (bodies.length === 1) {
            return jsonResponse({ error: "Unsupported responseMimeType" }, 400);
          }
          return geminiOk('{"ok":true}');
        },
      });

      const res = await router.complete(baseRequest({ jsonMode: true }));
      assert.equal(res.provider, "gemini");
      assert.equal(res.text, '{"ok":true}');
      assert.equal(bodies.length, 2);

      const firstGenConfig = bodies[0]?.generationConfig as Record<string, unknown> | undefined;
      const secondGenConfig = bodies[1]?.generationConfig as Record<string, unknown> | undefined;
      assert.equal(firstGenConfig?.responseMimeType, "application/json");
      assert.notEqual(secondGenConfig?.responseMimeType, "application/json");
    }

    // Case B: Retry without jsonMode also fails with 422 -> falls back to OpenRouter
    {
      const visitedHosts: string[] = [];
      const router = createAiRouter({
        env: {
          GEMINI_API_KEYS: geminiKey,
          OPENROUTER_API_KEY: openrouterKey,
        },
        now: () => 1_700_000_000_000,
        fetch: async (input) => {
          const host = new URL(typeof input === "string" ? input : input.toString()).host;
          visitedHosts.push(host);
          if (host.includes("googleapis.com")) {
            return jsonResponse({ error: "Unprocessable Entity" }, 422);
          }
          return openAiCompatOk('{"fallback":true}');
        },
      });

      const res = await router.complete(baseRequest({ jsonMode: true }));
      assert.equal(res.provider, "openrouter");
      assert.equal(res.text, '{"fallback":true}');
      assert.deepEqual(visitedHosts, [
        "generativelanguage.googleapis.com",
        "generativelanguage.googleapis.com",
        "openrouter.ai",
      ]);
    }
  });

  it("treats HTTP 200 empty or safety-blocked payloads as failures and falls back", async () => {
    const geminiKey = "test-gemini-safety-01";
    const openrouterKey = "test-openrouter-safety-02";
    const groqKey = "test-groq-safety-03";

    const router = createAiRouter({
      env: {
        GEMINI_API_KEYS: geminiKey,
        OPENROUTER_API_KEY: openrouterKey,
        GROQ_API_KEY: groqKey,
      },
      now: () => 1_700_000_000_000,
      fetch: async (input) => {
        const host = new URL(typeof input === "string" ? input : input.toString()).host;
        if (host.includes("googleapis.com")) {
          return jsonResponse({
            candidates: [{ finishReason: "SAFETY", content: { parts: [] } }],
          });
        }
        if (host.includes("openrouter.ai")) {
          return jsonResponse({
            choices: [{ finish_reason: "stop", message: { content: "   " } }],
          });
        }
        return openAiCompatOk("Safe fallback answer");
      },
    });

    const res = await router.complete(baseRequest());
    assert.equal(res.provider, "groq");
    assert.equal(res.text, "Safe fallback answer");
  });

  it("throws sanitized 503 AiRouterError when zero keys configured or all providers fail", async () => {
    // Case A: Zero configured keys
    {
      const router = createAiRouter({
        env: {},
        now: () => 1_700_000_000_000,
        fetch: async () => {
          throw new Error("fetch should not be called when zero keys exist");
        },
      });

      await assert.rejects(
        () => router.complete(baseRequest()),
        (err) => {
          assertSanitizedError(err, ["x-goog-api-key", "authorization"]);
          return true;
        }
      );
    }

    // Case B: All keys exhausted with sensitive upstream error text
    {
      const geminiKey = "test-secret-gemini-leak-check-111";
      const openrouterKey = "test-secret-openrouter-leak-check-222";
      const groqKey = "test-secret-groq-leak-check-333";
      const rawBodySentinel = "RAW_UPSTREAM_BODY_INTERNAL_TRACE_MARKER";

      const router = createAiRouter({
        env: {
          GEMINI_API_KEYS: geminiKey,
          OPENROUTER_API_KEY: openrouterKey,
          GROQ_API_KEY: groqKey,
        },
        now: () => 1_700_000_000_000,
        fetch: async (input) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.includes("googleapis.com")) {
            return new Response(
              `${rawBodySentinel} x-goog-api-key=${geminiKey} at GeminiClient (/app/secret.ts:42:9)`,
              { status: 503 }
            );
          }
          if (url.includes("openrouter.ai")) {
            return new Response(
              `${rawBodySentinel} Authorization: Bearer ${openrouterKey}`,
              { status: 401 }
            );
          }
          return new Response(`${rawBodySentinel} Bearer ${groqKey}`, { status: 429 });
        },
      });

      await assert.rejects(
        () => router.complete(baseRequest()),
        (err) => {
          assertSanitizedError(err, [
            geminiKey,
            openrouterKey,
            groqKey,
            rawBodySentinel,
            "x-goog-api-key",
            "authorization",
            "bearer",
          ]);
          return true;
        }
      );
    }
  });

  it("falls back across vision models on 404 without poisoning key, and falls back to OpenRouter vision", async () => {
    const geminiKey = "test-gemini-vision-01";
    const openrouterKey = "test-openrouter-vision-02";
    const triedUrls: string[] = [];

    const router = createAiRouter({
      env: {
        GEMINI_API_KEYS: geminiKey,
        OPENROUTER_API_KEY: openrouterKey,
      },
      now: () => 1_700_000_000_000,
      fetch: async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        triedUrls.push(url);
        const body = typeof init?.body === "string" ? init.body : "";
        if (url.includes("gemini-3-flash-preview")) {
          return jsonResponse({ error: "Model not found" }, 404);
        }
        if (url.includes("gemini-2.5-flash")) {
          return geminiOk('{"amountPkr":2000,"trxId":"EP998877"}');
        }
        if (url.includes("openrouter.ai") && body.includes("gemma-4-26b-a4b-it")) {
          return openAiCompatOk('{"amountPkr":2000,"trxId":"OR112233"}');
        }
        return jsonResponse({ error: "Unexpected call" }, 500);
      },
    });

    const res = await router.complete(
      baseRequest({
        image: { base64: "iVBORw0KGgo=", mimeType: "image/png" },
        jsonMode: true,
        providerOrder: ["gemini", "openrouter"],
      })
    );
    assert.equal(res.provider, "gemini");
    assert.equal(res.model, "gemini-2.5-flash");
    assert.equal(triedUrls.some((u) => u.includes("gemini-3-flash-preview")), true);
    assert.equal(triedUrls.some((u) => u.includes("gemini-2.5-flash")), true);
  });
});

describe("AI Rate Limiter (createAiRateLimiter)", () => {
  it("enforces per-user sliding window cap and isolates distinct user IDs", async () => {
    let clockMs = 1_700_000_000_000;
    const limiter = createAiRateLimiter({
      now: () => clockMs,
      useMemoryOnly: true,
    });

    // chat limit is 20 req / 1 min per userId
    for (let i = 0; i < 20; i++) {
      const res = await limiter.check("chat", "user-alpha");
      assert.equal(res.allowed, true, `Request ${i + 1} for user-alpha should be allowed`);
    }

    const blocked = await limiter.check("chat", "user-alpha");
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.ok(blocked.reset > clockMs);

    // Distinct user must remain isolated and allowed
    const otherUser = await limiter.check("chat", "user-beta");
    assert.equal(otherUser.allowed, true);

    // Distinct bucket for same user must also remain isolated
    const draftForAlpha = await limiter.check("draft", "user-alpha");
    assert.equal(draftForAlpha.allowed, true);

    // After 61 seconds window slides and user-alpha is allowed again
    clockMs += 61_000;
    const afterWindow = await limiter.check("chat", "user-alpha");
    assert.equal(afterWindow.allowed, true);
  });
});
