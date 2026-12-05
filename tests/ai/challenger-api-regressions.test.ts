import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { NextRequest } from "next/server";
import type { AiCompletionRequest, AiCompletionResult } from "@/lib/ai/types";
import type { StaffCheckResult, StaffProfile } from "@/lib/auth/staff";

const VALID_PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

const VALID_WEBP_BYTES = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

const WAV_BYTES = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00,
  0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20,
]);

const ELF_BYTES = Uint8Array.from([
  0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
]);

const CR_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "33333333-3333-4333-8333-333333333333";
const TRANSFER_NULL_RECEIPT = "44444444-4444-4444-8444-444444444441";
const TRANSFER_VALID = "44444444-4444-4444-8444-444444444442";
const TRANSFER_MISSING = "44444444-4444-4444-8444-444444444499";

const adminProfile: StaffProfile = {
  user_id: ADMIN_ID,
  email: "admin@awkum.edu.pk",
  full_name: "Admin User",
  role: "admin",
  assigned_program: null,
  assigned_semester: null,
  assigned_section: null,
  phone: null,
  photo_path: null,
  onboarding_status: "active",
  own_registration_id: null,
  reject_reason: null,
  active: true,
  created_at: "2026-05-01T00:00:00Z",
};

let lastAiReq: AiCompletionRequest | null = null;

mock.module("@/lib/auth/staff", {
  namedExports: {
    checkStaffSession: async (): Promise<StaffCheckResult> => ({
      ok: true,
      userId: adminProfile.user_id,
      email: adminProfile.email,
      profile: adminProfile,
      aal: null,
    }),
  },
});

mock.module("@/lib/ai/rate-limit", {
  namedExports: {
    enforceAiRateLimit: async () => ({
      allowed: true,
      remaining: 19,
      reset: Date.now() + 60_000,
      limit: 20,
    }),
  },
});

mock.module("@/lib/ai/router", {
  namedExports: {
    AiRouterError: class extends Error {
      readonly status = 503;
    },
    callAi: async (req: AiCompletionRequest): Promise<AiCompletionResult> => {
      lastAiReq = req;
      return {
        text: JSON.stringify({
          title: "Notice Title",
          message: "Clear polished message.",
          amountPkr: 2000,
          trxId: "EP123456",
          qualityOk: true,
          blurryWarning: false,
          croppedWarning: false,
          warnings: [],
          summary: "Clear slip",
        }),
        provider: "gemini",
        model: "gemini-2.5-flash",
        attempts: 1,
      };
    },
  },
});

const dbTables: Record<string, Array<Record<string, unknown>>> = {
  staff_profiles: [
    {
      user_id: ADMIN_ID,
      full_name: "Admin User",
      role: "admin",
      assigned_program: null,
      assigned_semester: null,
      assigned_section: null,
    },
    {
      user_id: CR_ID,
      full_name: "Bilal CR",
      role: "cr",
      assigned_program: "bscs",
      assigned_semester: 6,
      assigned_section: "A",
    },
  ],
  registrations: [],
  cr_transfers: [
    {
      id: TRANSFER_NULL_RECEIPT,
      cr_staff_id: CR_ID,
      amount: 2000,
      transfer_method: "cash",
      trx_id: null,
      receipt_path: null,
      status: "pending",
      created_at: "2026-05-10T10:00:00Z",
    },
    {
      id: TRANSFER_VALID,
      cr_staff_id: CR_ID,
      amount: 2000,
      transfer_method: "easypaisa",
      trx_id: "EP123456",
      receipt_path: "online/valid.png",
      status: "pending",
      created_at: "2026-05-10T10:00:00Z",
    },
  ],
  cash_handovers: [],
  event_settings: [
    {
      id: 1,
      event_title: "Party",
      fee_amount: 2000,
      registration_open: true,
      cash_submissions_open: true,
      cr_passes_enabled: true,
      admin_contact_phone: "03341043109",
    },
  ],
  audit_log: [],
};

mock.module("@/lib/supabase/admin", {
  namedExports: {
    createSupabaseAdminClient: () => ({
      from(table: string) {
        const eqs: Array<[string, unknown]> = [];
        const ins: Array<[string, unknown[]]> = [];
        const neqs: Array<[string, unknown]> = [];
        let single = false;
        const exec = () => {
          let rows = (dbTables[table] ?? []).map((r) => ({ ...r }));
          for (const [c, v] of eqs) rows = rows.filter((r) => r[c] === v);
          for (const [c, vs] of ins) rows = rows.filter((r) => vs.includes(r[c]));
          for (const [c, v] of neqs) rows = rows.filter((r) => r[c] !== v);
          return { data: single ? (rows[0] ?? null) : rows, error: null };
        };
        const builder = {
          select() {
            return builder;
          },
          eq(c: string, v: unknown) {
            eqs.push([c, v]);
            return builder;
          },
          in(c: string, vs: unknown[]) {
            ins.push([c, vs]);
            return builder;
          },
          neq(c: string, v: unknown) {
            neqs.push([c, v]);
            return builder;
          },
          order() {
            return builder;
          },
          limit() {
            return builder;
          },
          maybeSingle() {
            single = true;
            return Promise.resolve(exec());
          },
          then<TResult1 = unknown, TResult2 = never>(
            res?: ((v: unknown) => TResult1 | PromiseLike<TResult1>) | null,
            rej?: ((e: unknown) => TResult2 | PromiseLike<TResult2>) | null
          ) {
            return Promise.resolve(exec()).then(res, rej);
          },
        };
        return builder;
      },
      storage: {
        from() {
          return {
            async download(p: string) {
              if (p === "online/valid.png") {
                return { data: new Blob([Buffer.from(VALID_PNG_BYTES)]), error: null };
              }
              return { data: null, error: { message: "Not found" } };
            },
          };
        },
      },
    }),
  },
});

const { POST: chatPost } = await import("@/app/api/ai/chat/route");
const { POST: receiptPost } = await import("@/app/api/ai/receipt-scan/route");
const { POST: draftPost } = await import("@/app/api/ai/draft/route");

function makeReq(url: string, body: unknown): NextRequest {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

describe("Gate 2 Challenger: API Route Input & Auth Boundaries", () => {
  it("enforces exact whitespace, control-char, and length boundaries on /api/ai/chat and /api/ai/draft", async () => {
    assert.equal((await chatPost(makeReq("http://localhost/api/ai/chat", { message: "   \n\t  " }))).status, 400);
    assert.equal((await chatPost(makeReq("http://localhost/api/ai/chat", { message: "a".repeat(1200) }))).status, 200);
    assert.equal((await chatPost(makeReq("http://localhost/api/ai/chat", { message: `  ${"a".repeat(1200)}  ` }))).status, 200);
    assert.equal((await chatPost(makeReq("http://localhost/api/ai/chat", { message: "a".repeat(1201) }))).status, 400);
    assert.equal((await chatPost(makeReq("http://localhost/api/ai/chat", { message: "Hello\u0000\u0007World" }))).status, 200);
    assert.equal(
      (
        await chatPost(
          makeReq("http://localhost/api/ai/chat", {
            message: "hi",
            history: Array.from({ length: 8 }, () => ({ role: "user", content: "a".repeat(1200) })),
          })
        )
      ).status,
      200
    );
    assert.equal(
      (
        await chatPost(
          makeReq("http://localhost/api/ai/chat", {
            message: "hi",
            history: Array.from({ length: 9 }, () => ({ role: "user", content: "turn" })),
          })
        )
      ).status,
      400
    );
    assert.equal(
      (
        await chatPost(
          makeReq("http://localhost/api/ai/chat", {
            message: "hi",
            history: [{ role: "user", content: "   " }],
          })
        )
      ).status,
      400
    );

    assert.equal(
      (
        await draftPost(
          makeReq("http://localhost/api/ai/draft", {
            target: "announcement",
            language: "en",
            notes: "   \t  ",
          })
        )
      ).status,
      400
    );
    assert.equal(
      (
        await draftPost(
          makeReq("http://localhost/api/ai/draft", {
            target: "announcement",
            language: "en",
            notes: "ab",
          })
        )
      ).status,
      400
    );
    assert.equal(
      (
        await draftPost(
          makeReq("http://localhost/api/ai/draft", {
            target: "announcement",
            language: "en",
            notes: "abc",
          })
        )
      ).status,
      200
    );
    assert.equal(
      (
        await draftPost(
          makeReq("http://localhost/api/ai/draft", {
            target: "announcement",
            language: "en",
            notes: "n".repeat(1500),
          })
        )
      ).status,
      200
    );
    assert.equal(
      (
        await draftPost(
          makeReq("http://localhost/api/ai/draft", {
            target: "announcement",
            language: "en",
            notes: "n".repeat(1501),
          })
        )
      ).status,
      400
    );
    // crStaffId pointing to an admin instead of cr/gr must return 404
    assert.equal(
      (
        await draftPost(
          makeReq("http://localhost/api/ai/draft", {
            target: "direct_message",
            language: "en",
            notes: "Please settle cash",
            recipientContext: { crStaffId: ADMIN_ID },
          })
        )
      ).status,
      404
    );
  });

  it("enforces magic-byte spoofing checks, exact 4 MB vs 4 MB + 1 limits, and admin_settlement boundaries", async () => {
    const spoofPngRes = await receiptPost(
      makeReq("http://localhost/api/ai/receipt-scan", {
        mode: "cr_precheck",
        mimeType: "image/jpeg",
        imageBase64: `data:image/jpeg;base64,${Buffer.from(VALID_PNG_BYTES).toString("base64")}`,
      })
    );
    assert.equal(spoofPngRes.status, 200);
    assert.equal(lastAiReq?.image?.mimeType, "image/png");

    const webpRes = await receiptPost(
      makeReq("http://localhost/api/ai/receipt-scan", {
        mode: "cr_precheck",
        mimeType: "image/webp",
        imageBase64: Buffer.from(VALID_WEBP_BYTES).toString("base64"),
      })
    );
    assert.equal(webpRes.status, 200);
    assert.equal(lastAiReq?.image?.mimeType, "image/webp");

    assert.equal(
      (
        await receiptPost(
          makeReq("http://localhost/api/ai/receipt-scan", {
            mode: "cr_precheck",
            mimeType: "image/webp",
            imageBase64: Buffer.from(WAV_BYTES).toString("base64"),
          })
        )
      ).status,
      400
    );

    assert.equal(
      (
        await receiptPost(
          makeReq("http://localhost/api/ai/receipt-scan", {
            mode: "cr_precheck",
            mimeType: "image/jpeg",
            imageBase64: Buffer.from(ELF_BYTES).toString("base64"),
          })
        )
      ).status,
      400
    );

    const exact4Mb = Buffer.alloc(4 * 1024 * 1024, 0);
    Buffer.from(VALID_PNG_BYTES).copy(exact4Mb, 0);
    assert.equal(
      (
        await receiptPost(
          makeReq("http://localhost/api/ai/receipt-scan", {
            mode: "cr_precheck",
            mimeType: "image/png",
            imageBase64: exact4Mb.toString("base64"),
          })
        )
      ).status,
      200
    );

    const over4Mb = Buffer.alloc(4 * 1024 * 1024 + 1, 0);
    Buffer.from(VALID_PNG_BYTES).copy(over4Mb, 0);
    assert.equal(
      (
        await receiptPost(
          makeReq("http://localhost/api/ai/receipt-scan", {
            mode: "cr_precheck",
            mimeType: "image/png",
            imageBase64: over4Mb.toString("base64"),
          })
        )
      ).status,
      413
    );

    assert.equal(
      (
        await receiptPost(
          makeReq("http://localhost/api/ai/receipt-scan", {
            mode: "admin_settlement",
            transferId: TRANSFER_NULL_RECEIPT,
          })
        )
      ).status,
      400
    );

    assert.equal(
      (
        await receiptPost(
          makeReq("http://localhost/api/ai/receipt-scan", {
            mode: "admin_settlement",
          })
        )
      ).status,
      400
    );

    assert.equal(
      (
        await receiptPost(
          makeReq("http://localhost/api/ai/receipt-scan", {
            mode: "admin_settlement",
            transferId: TRANSFER_MISSING,
          })
        )
      ).status,
      404
    );

    assert.equal(
      (
        await receiptPost(
          makeReq("http://localhost/api/ai/receipt-scan", {
            mode: "admin_settlement",
            transferId: TRANSFER_VALID,
          })
        )
      ).status,
      200
    );
  });
});
