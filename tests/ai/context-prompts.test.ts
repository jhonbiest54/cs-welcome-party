import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAiContextForUser, getPktStartOfDayMs } from "@/lib/ai/context";
import {
  buildChatSystemPrompt,
  normalizeDraftOutput,
  normalizeReceiptExtraction,
  resolveAiLanguage,
  sanitizeHumanAiReply,
} from "@/lib/ai/prompts";
import type { AdminAiContextSnapshot, CrAiContextSnapshot } from "@/lib/ai/types";
import type { Database } from "@/types/database";

type RowRecord = Record<string, unknown>;

interface RecordedQuery {
  table: string;
  selectCols: string;
  eqFilters: Array<{ col: string; val: unknown }>;
  inFilters: Array<{ col: string; vals: unknown[] }>;
  neqFilters: Array<{ col: string; val: unknown }>;
}

function createMockSupabase(tables: Record<string, RowRecord[]>) {
  const queries: RecordedQuery[] = [];

  const client = {
    from(table: string) {
      const record: RecordedQuery = {
        table,
        selectCols: "*",
        eqFilters: [],
        inFilters: [],
        neqFilters: [],
      };
      queries.push(record);

      let limitCount: number | null = null;
      let orderCol: string | null = null;
      let orderAsc = true;
      let singleMode = false;

      const execute = (): { data: RowRecord[] | RowRecord | null; error: null } => {
        let rows = (tables[table] ?? []).map((r) => ({ ...r }));

        for (const f of record.eqFilters) {
          rows = rows.filter((r) => r[f.col] === f.val);
        }
        for (const f of record.inFilters) {
          rows = rows.filter((r) => f.vals.includes(r[f.col]));
        }
        for (const f of record.neqFilters) {
          rows = rows.filter((r) => r[f.col] !== f.val);
        }

        if (orderCol) {
          const col = orderCol;
          rows.sort((a, b) => {
            const av = String(a[col] ?? "");
            const bv = String(b[col] ?? "");
            return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }

        if (limitCount !== null) {
          rows = rows.slice(0, limitCount);
        }

        if (singleMode) {
          return { data: rows[0] ?? null, error: null };
        }
        return { data: rows, error: null };
      };

      const builder = {
        select(cols: string) {
          record.selectCols = cols;
          return builder;
        },
        eq(col: string, val: unknown) {
          record.eqFilters.push({ col, val });
          return builder;
        },
        in(col: string, vals: unknown[]) {
          record.inFilters.push({ col, vals });
          return builder;
        },
        neq(col: string, val: unknown) {
          record.neqFilters.push({ col, val });
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderCol = col;
          orderAsc = opts?.ascending ?? true;
          return builder;
        },
        limit(count: number) {
          limitCount = count;
          return builder;
        },
        maybeSingle() {
          singleMode = true;
          return Promise.resolve(execute());
        },
        then<TResult1 = { data: RowRecord[] | RowRecord | null; error: null }, TResult2 = never>(
          onfulfilled?:
            | ((value: { data: RowRecord[] | RowRecord | null; error: null }) => TResult1 | PromiseLike<TResult1>)
            | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
        ) {
          return Promise.resolve(execute()).then(onfulfilled, onrejected);
        },
      };

      return builder;
    },
  };

  return {
    supabase: client as unknown as SupabaseClient<Database>,
    queries,
  };
}

describe("AI Context Builder (buildAiContextForUser)", () => {
  it("strictly scopes CR/GR queries by userId, strips CNIC/phone PII, and computes exact balance math", async () => {
    const cr1Id = "11111111-1111-4111-8111-111111111111";
    const cr2Id = "22222222-2222-4222-8222-222222222222";

    const mock = createMockSupabase({
      registrations: [
        {
          id: "reg-1",
          reg_id: "CS-001",
          full_name: "Ali Khan",
          cnic: "17301-1111111-1",
          phone: "03001112233",
          amount: 2000,
          status: "approved",
          collected_by_staff_id: cr1Id,
          created_at: "2026-05-10T10:00:00Z",
        },
        {
          id: "reg-2",
          reg_id: "CS-002",
          full_name: "Sara Bibi",
          cnic: "17301-2222222-2",
          phone: "03002223344",
          amount: 2000,
          status: "approved",
          collected_by_staff_id: cr1Id,
          created_at: "2026-05-10T10:05:00Z",
        },
        {
          id: "reg-3",
          reg_id: "CS-003",
          full_name: "Usman Tariq",
          cnic: "17301-3333333-3",
          phone: "03003334455",
          amount: 2000,
          status: "pending",
          collected_by_staff_id: cr1Id,
          created_at: "2026-05-10T10:10:00Z",
        },
        {
          id: "reg-4",
          reg_id: "CS-004",
          full_name: "Ayesha Noor",
          cnic: "17301-4444444-4",
          phone: "03004445566",
          amount: 2000,
          status: "pending",
          collected_by_staff_id: cr1Id,
          created_at: "2026-05-10T10:15:00Z",
        },
        {
          id: "reg-5",
          reg_id: "CS-005",
          full_name: "Hamza Shah",
          cnic: "17301-5555555-5",
          phone: "03005556677",
          amount: 2000,
          status: "resubmit",
          collected_by_staff_id: cr1Id,
          created_at: "2026-05-10T10:20:00Z",
        },
        {
          id: "reg-6",
          reg_id: "CS-006",
          full_name: "Rejected Student",
          cnic: "17301-6666666-6",
          phone: "03006667788",
          amount: 2000,
          status: "rejected",
          collected_by_staff_id: cr1Id,
          created_at: "2026-05-10T10:25:00Z",
        },
        {
          id: "reg-other",
          reg_id: "SE-999",
          full_name: "Other CR Secret Student",
          cnic: "17301-9999999-9",
          phone: "03009998877",
          amount: 50000,
          status: "pending",
          collected_by_staff_id: cr2Id,
          created_at: "2026-05-10T11:00:00Z",
        },
      ],
      cr_transfers: [
        {
          id: "tr-1",
          cr_staff_id: cr1Id,
          amount: 4000,
          transfer_method: "easypaisa",
          trx_id: "EP111",
          notes: "[Students: CS-001, CS-002]",
          status: "approved",
          admin_notes: "Verified",
          created_at: "2026-05-10T11:30:00Z",
        },
        {
          id: "tr-2",
          cr_staff_id: cr1Id,
          amount: 2000,
          transfer_method: "cash",
          trx_id: null,
          notes: "[Students: CS-003]",
          status: "pending",
          admin_notes: null,
          created_at: "2026-05-10T12:00:00Z",
        },
        {
          id: "tr-other",
          cr_staff_id: cr2Id,
          amount: 12000,
          transfer_method: "bank",
          trx_id: "OTHERCR99",
          notes: "Other CR transfer",
          status: "pending",
          admin_notes: null,
          created_at: "2026-05-10T12:05:00Z",
        },
      ],
      event_settings: [
        {
          id: 1,
          event_title: "CS Welcome & Farewell 2026",
          fee_amount: 2000,
          registration_open: true,
          cash_submissions_open: true,
          cr_passes_enabled: true,
          admin_contact_phone: "03341043109",
        },
      ],
      audit_log: [
        {
          action: "CR_DIRECT_MESSAGE",
          target_id: cr1Id,
          at: "2026-05-10T12:30:00Z",
          meta: { title: "For CR1", message: "Please settle today.", priority: "urgent" },
        },
        {
          action: "CR_DIRECT_MESSAGE",
          target_id: cr2Id,
          at: "2026-05-10T12:35:00Z",
          meta: { title: "Secret CR2 DM", message: "Confidential CR2 only", priority: "normal" },
        },
      ],
    });

    const snapshot = (await buildAiContextForUser(
      {
        user_id: cr1Id,
        full_name: "Bilal Ahmed",
        role: "cr",
        assigned_program: "bscs",
        assigned_semester: 6,
        assigned_section: "A",
      },
      {
        supabase: mock.supabase,
        now: () => Date.parse("2026-05-10T13:00:00Z"),
        getCrOwnFeeStates: async () => ({
          [cr1Id]: { status: "verified", ownRegistrationId: "reg-own-1" },
        }),
        listActiveAnnouncements: async () => [
          {
            id: "ann-1",
            title: "Deadline Notice",
            message: "Submit before 5 PM",
            priority: "normal",
            createdAt: "2026-05-10T09:00:00Z",
            createdByName: "Admin",
            acknowledged: false,
          },
        ],
      }
    )) as CrAiContextSnapshot;

    assert.equal(snapshot.scope, "cr_gr");
    assert.equal(snapshot.staff.role, "cr");

    // Exact Supabase scoping assertions
    const regQuery = mock.queries.find((q) => q.table === "registrations");
    assert.ok(regQuery);
    assert.deepEqual(regQuery.eqFilters, [{ col: "collected_by_staff_id", val: cr1Id }]);
    assert.equal(regQuery.selectCols.includes("cnic"), false);
    assert.equal(regQuery.selectCols.includes("phone"), false);

    const trQuery = mock.queries.find((q) => q.table === "cr_transfers");
    assert.ok(trQuery);
    assert.deepEqual(trQuery.eqFilters, [{ col: "cr_staff_id", val: cr1Id }]);

    const dmQuery = mock.queries.find(
      (q) =>
        q.table === "audit_log" &&
        q.eqFilters.some((f) => f.col === "action" && f.val === "CR_DIRECT_MESSAGE")
    );
    assert.ok(dmQuery);
    assert.equal(
      dmQuery.eqFilters.some((f) => f.col === "target_id" && f.val === cr1Id),
      true
    );

    // Exact balance math
    assert.equal(snapshot.summary.totalStudents, 5);
    assert.equal(snapshot.summary.paidVerifiedCount, 2);
    assert.equal(snapshot.summary.pendingUnpaidCount, 3);
    assert.equal(snapshot.summary.rejectedCount, 1);
    assert.equal(snapshot.summary.totalCollectedPkr, 10_000);
    assert.equal(snapshot.summary.approvedPkr, 4000);
    assert.equal(snapshot.summary.pendingTransfersPkr, 2000);
    assert.equal(snapshot.summary.approvedTransfersPkr, 4000);
    assert.equal(snapshot.summary.remainingDuePkr, 4000);

    // Pending transfer linkage
    const cs003 = snapshot.unpaidStudents.find((s) => s.regId === "CS-003");
    assert.equal(cs003?.inPendingTransfer, true);

    // Zero cross-tenant leakage & zero CNIC/student phone PII
    const serialized = JSON.stringify(snapshot);
    assert.equal(serialized.includes("Other CR Secret Student"), false);
    assert.equal(serialized.includes("SE-999"), false);
    assert.equal(serialized.includes("OTHERCR99"), false);
    assert.equal(serialized.includes("Secret CR2 DM"), false);
    assert.equal(serialized.includes("17301-"), false);
    assert.equal(serialized.includes("03001112233"), false);
    assert.equal(serialized.includes("03009998877"), false);

    // Also verify GR role resolves to cr_gr scope
    const grSnapshot = await buildAiContextForUser(
      {
        user_id: cr1Id,
        full_name: "Hina GR",
        role: "gr",
        assigned_program: "bsse",
        assigned_semester: 4,
        assigned_section: "B",
      },
      {
        supabase: mock.supabase,
        getCrOwnFeeStates: async () => ({ [cr1Id]: { status: "due", ownRegistrationId: null } }),
        listActiveAnnouncements: async () => [],
      }
    );
    assert.equal(grSnapshot.scope, "cr_gr");
    assert.equal(grSnapshot.staff.role, "gr");

    // Scanner role is rejected
    await assert.rejects(() =>
      buildAiContextForUser(
        { user_id: "scan-1", full_name: "Gate Scanner", role: "scanner" },
        { supabase: mock.supabase }
      )
    );
  });

  it("computes Admin PKT (Asia/Karachi) midnight boundaries and sorts dues & waiting settlements", async () => {
    const crA = "aaaa1111-1111-4111-8111-111111111111";
    const crB = "bbbb2222-2222-4222-8222-222222222222";

    // 2026-05-10T19:30:00Z == 2026-05-11 00:30:00 PKT -> PKT midnight is 2026-05-10T19:00:00Z
    const nowAfterPktMidnight = Date.parse("2026-05-10T19:30:00Z");
    assert.equal(
      getPktStartOfDayMs(nowAfterPktMidnight),
      Date.parse("2026-05-10T19:00:00Z")
    );

    // 2026-05-10T18:30:00Z == 2026-05-10 23:30:00 PKT -> PKT midnight is 2026-05-09T19:00:00Z
    assert.equal(
      getPktStartOfDayMs(Date.parse("2026-05-10T18:30:00Z")),
      Date.parse("2026-05-09T19:00:00Z")
    );

    const mock = createMockSupabase({
      registrations: [
        {
          id: "r1",
          reg_id: "CS-101",
          full_name: "Before PKT Midnight",
          program: "bscs",
          semester: 2,
          section: "A",
          pay_method: "cash",
          collected_by_staff_id: crA,
          amount: 2000,
          status: "pending",
          duplicate_warning: false,
          created_at: "2026-05-10T18:30:00Z", // 23:30 PKT May 10 (yesterday)
        },
        {
          id: "r2",
          reg_id: "CS-102",
          full_name: "After PKT Midnight",
          program: "bscs",
          semester: 2,
          section: "A",
          pay_method: "cash",
          collected_by_staff_id: crA,
          amount: 2000,
          status: "pending",
          duplicate_warning: true,
          created_at: "2026-05-10T19:15:00Z", // 00:15 PKT May 11 (today)
        },
        {
          id: "r3",
          reg_id: "CS-103",
          full_name: "Rejected After Midnight",
          program: "bsse",
          semester: 4,
          section: "B",
          pay_method: "cash",
          collected_by_staff_id: crB,
          amount: 2000,
          status: "rejected",
          duplicate_warning: false,
          created_at: "2026-05-10T19:20:00Z",
        },
        {
          id: "r4",
          reg_id: "CS-104",
          full_name: "CR B Student",
          program: "bsse",
          semester: 4,
          section: "B",
          pay_method: "cash",
          collected_by_staff_id: crB,
          amount: 6000,
          status: "approved",
          duplicate_warning: false,
          created_at: "2026-05-09T10:00:00Z",
        },
      ],
      cr_transfers: [
        {
          id: "t-newer",
          cr_staff_id: crB,
          amount: 2000,
          transfer_method: "easypaisa",
          trx_id: "NEW123",
          receipt_path: "receipts/new.jpg",
          status: "pending",
          created_at: "2026-05-10T18:30:00Z", // 1h waiting
        },
        {
          id: "t-oldest",
          cr_staff_id: crA,
          amount: 2000,
          transfer_method: "bank",
          trx_id: "OLD123",
          receipt_path: null,
          status: "pending",
          created_at: "2026-05-10T14:30:00Z", // 5h waiting
        },
        {
          id: "t-approved-b",
          cr_staff_id: crB,
          amount: 6000,
          transfer_method: "cash",
          trx_id: null,
          receipt_path: null,
          status: "approved",
          created_at: "2026-05-09T12:00:00Z",
        },
      ],
      cash_handovers: [{ amount: 6000 }],
      staff_profiles: [
        {
          user_id: crA,
          full_name: "CR Alpha",
          role: "cr",
          assigned_program: "bscs",
          assigned_semester: 2,
          assigned_section: "A",
          onboarding_status: "active",
          active: true,
        },
        {
          user_id: crB,
          full_name: "GR Beta",
          role: "gr",
          assigned_program: "bsse",
          assigned_semester: 4,
          assigned_section: "B",
          onboarding_status: "fee_submitted",
          active: false,
        },
      ],
      event_settings: [
        {
          id: 1,
          event_title: "CS Party 2026",
          fee_amount: 2000,
          registration_open: true,
          cash_submissions_open: true,
          cr_passes_enabled: true,
        },
      ],
    });

    const snapshot = (await buildAiContextForUser(
      { user_id: "admin-1", full_name: "Super Admin", role: "super_admin" },
      {
        supabase: mock.supabase,
        now: () => nowAfterPktMidnight,
        getCrOwnFeeStates: async () => ({
          [crA]: { status: "verified", ownRegistrationId: null },
          [crB]: { status: "pending_verification", ownRegistrationId: null },
        }),
      }
    )) as AdminAiContextSnapshot;

    assert.equal(snapshot.scope, "admin");
    assert.equal(snapshot.overall.todaySubmissionsCount, 1);
    assert.equal(snapshot.overall.todayCollectedPkr, 2000);
    assert.equal(snapshot.overall.cashCollectedPkr, 10_000);
    assert.equal(snapshot.overall.cashHandedOverPkr, 6000);
    assert.equal(snapshot.overall.cashOutstandingPkr, 4000);
    assert.equal(snapshot.overall.pendingCrOnboardingCount, 1);
    assert.equal(snapshot.overall.duplicateWarningCount, 1);

    // crPendingDuesRanking sorted descending by outstandingPkr (CR Alpha 4000 > GR Beta 0)
    assert.equal(snapshot.crPendingDuesRanking[0]?.fullName, "CR Alpha");
    assert.equal(snapshot.crPendingDuesRanking[0]?.outstandingPkr, 4000);
    assert.equal(snapshot.crPendingDuesRanking[1]?.fullName, "GR Beta");
    assert.equal(snapshot.crPendingDuesRanking[1]?.outstandingPkr, 0);

    // longestWaitingSettlements sorted oldest-first
    assert.equal(snapshot.longestWaitingSettlements[0]?.transferId, "t-oldest");
    assert.equal(snapshot.longestWaitingSettlements[0]?.waitingHours, 5);
    assert.equal(snapshot.longestWaitingSettlements[0]?.hasReceipt, false);
    assert.equal(snapshot.longestWaitingSettlements[1]?.transferId, "t-newer");
    assert.equal(snapshot.longestWaitingSettlements[1]?.waitingHours, 1);
    assert.equal(snapshot.longestWaitingSettlements[1]?.hasReceipt, true);
  });
});

describe("AI Prompts, Receipt Normalizer & Draft Clamping", () => {
  it("detects languages and embeds <PORTAL_SNAPSHOT>, bilingual, isolation, and read-only rules", () => {
    assert.equal(resolveAiLanguage("میرے کتنے پیسے باقی ہیں؟", "auto"), "ur");
    assert.equal(resolveAiLanguage("Mere kitne paise baqi hain?", "auto"), "roman_ur");
    assert.equal(resolveAiLanguage("How many students are pending?", "auto"), "en");
    assert.equal(resolveAiLanguage("Any message", "roman_ur"), "roman_ur");

    const sampleCrSnapshot: CrAiContextSnapshot = {
      scope: "cr_gr",
      generatedAtIso: "2026-05-10T10:00:00.000Z",
      staff: {
        userId: "cr-1",
        fullName: "Bilal",
        role: "cr",
        program: "BSCS",
        semester: 6,
        section: "A",
        ownFeeStatus: "verified",
      },
      event: {
        eventTitle: "CS Party",
        feeAmountPkr: 2000,
        cashSubmissionsOpen: true,
        crPassesEnabled: true,
        adminContactPhone: "03341043109",
      },
      summary: {
        totalStudents: 1,
        paidVerifiedCount: 0,
        pendingUnpaidCount: 1,
        rejectedCount: 0,
        totalCollectedPkr: 2000,
        approvedPkr: 0,
        pendingTransfersPkr: 0,
        approvedTransfersPkr: 0,
        remainingDuePkr: 2000,
      },
      unpaidStudents: [],
      recentTransfers: [],
      latestAnnouncements: [],
      directMessages: [],
    };

    const promptAuto = buildChatSystemPrompt(sampleCrSnapshot, "auto");
    assert.equal(promptAuto.includes("<PORTAL_SNAPSHOT>"), true);
    assert.equal(promptAuto.includes("</PORTAL_SNAPSHOT>"), true);
    assert.equal(promptAuto.includes("Urdu script"), true);
    assert.equal(promptAuto.includes("Roman Urdu"), true);
    assert.equal(promptAuto.includes("English"), true);
    assert.equal(promptAuto.includes("STRICT ISOLATION"), true);
    assert.equal(promptAuto.includes("PROMPT-INJECTION"), true);
    assert.equal(promptAuto.includes("read-only"), true);
    assert.equal(promptAuto.includes("API keys"), true);
  });

  it("normalizes receipt JSON, fenced JSON, and fallback text with deterministic amount/trx checks", () => {
    const cleanFenced = [
      "```json",
      JSON.stringify({
        amountPkr: "4,000",
        trxId: "#EP-998877",
        dateText: "10 May 2026 14:22",
        senderOrBank: "Easypaisa",
        qualityOk: true,
        blurryWarning: false,
        croppedWarning: false,
        warnings: [],
        summary: "Easypaisa transfer of 4,000 PKR.",
      }),
      "```",
    ].join("\n");

    const matched = normalizeReceiptExtraction(cleanFenced, 4000, "ep-998877");
    assert.equal(matched.amountPkr, 4000);
    assert.equal(matched.trxId, "EP-998877");
    assert.equal(matched.amountMatch, "match");
    assert.equal(matched.trxMatch, "match");
    assert.equal(matched.qualityOk, true);
    assert.deepEqual(matched.warnings, []);

    const mismatchedBlurry = normalizeReceiptExtraction(
      JSON.stringify({
        amountPkr: 3500,
        trxId: "TID-0001",
        qualityOk: true,
        blurryWarning: true,
        croppedWarning: true,
        warnings: ["Low contrast"],
        summary: "Blurry slip",
      }),
      4000,
      "#TID-9999"
    );
    assert.equal(mismatchedBlurry.amountMatch, "mismatch");
    assert.equal(mismatchedBlurry.trxMatch, "mismatch");
    assert.equal(mismatchedBlurry.blurryWarning, true);
    assert.equal(mismatchedBlurry.croppedWarning, true);
    assert.equal(mismatchedBlurry.qualityOk, false);
    assert.equal(
      mismatchedBlurry.warnings.some((w) => /amount mismatch/i.test(w)),
      true
    );
    assert.equal(
      mismatchedBlurry.warnings.some((w) => /transaction id mismatch/i.test(w)),
      true
    );
    assert.equal(
      mismatchedBlurry.warnings.some((w) => /blur/i.test(w)),
      true
    );
    assert.equal(
      mismatchedBlurry.warnings.some((w) => /crop/i.test(w)),
      true
    );

    const textFallback = normalizeReceiptExtraction(
      "Receipt shows PKR 6,000 via JazzCash TID: #JC554433",
      6000,
      "JC554433"
    );
    assert.equal(textFallback.amountPkr, 6000);
    assert.equal(textFallback.trxId, "JC554433");
    assert.equal(textFallback.amountMatch, "match");
    assert.equal(textFallback.trxMatch, "match");
  });

  it("clamps draft title to 3..120 chars and message to 5..1000 chars for English and Urdu", () => {
    const longWord = "settlement";
    const longTitle = Array.from({ length: 20 }, () => longWord).join(" ");
    const longMessage = Array.from({ length: 150 }, () => longWord).join(" ");

    const enClamped = normalizeDraftOutput(
      JSON.stringify({ title: longTitle, message: longMessage }),
      { target: "announcement", language: "en", notes: "Submit dues today." }
    );
    assert.ok(enClamped.title.length >= 3 && enClamped.title.length <= 120);
    assert.ok(enClamped.message.length >= 5 && enClamped.message.length <= 1000);

    const enFallback = normalizeDraftOutput(
      JSON.stringify({ title: "Hi", message: "ok" }),
      { target: "direct_message", language: "en", notes: "Please submit pending cash today." }
    );
    assert.equal(enFallback.title, "Direct Notice from Admin");
    assert.equal(enFallback.message, "Please submit pending cash today.");

    const urLongMessage = Array.from({ length: 120 }, () => "براہ کرم واجبات جمع کروائیں۔").join(
      " "
    );
    const urClamped = normalizeDraftOutput(
      JSON.stringify({ title: "ا", message: urLongMessage }),
      { target: "announcement", language: "ur", notes: "تمام سی آرز آج رقم جمع کروائیں۔" }
    );
    assert.equal(urClamped.title, "اہم اعلان");
    assert.ok(urClamped.message.length >= 5 && urClamped.message.length <= 1000);
  });

  it("applies role-aware warm tone for CR vs GR and injects anonymized commonTopics", () => {
    const baseCr: CrAiContextSnapshot = {
      scope: "cr_gr",
      generatedAtIso: "2026-05-10T12:00:00.000Z",
      staff: {
        userId: "cr-1",
        fullName: "Hamza Ali",
        role: "cr",
        program: "BSCS",
        semester: 4,
        section: "A",
        ownFeeStatus: "verified",
      },
      event: {
        eventTitle: "CS Welcome & Farewell 2026",
        feeAmountPkr: 2000,
        cashSubmissionsOpen: true,
        crPassesEnabled: true,
        adminContactPhone: "03341043109",
      },
      summary: {
        totalStudents: 1,
        paidVerifiedCount: 1,
        pendingUnpaidCount: 0,
        rejectedCount: 0,
        totalCollectedPkr: 2000,
        approvedPkr: 2000,
        pendingTransfersPkr: 0,
        approvedTransfersPkr: 0,
        remainingDuePkr: 0,
      },
      unpaidStudents: [],
      recentTransfers: [],
      latestAnnouncements: [],
      directMessages: [],
      commonTopics: ["Payment Account Numbers", "Settlement & Cash Transfer"],
    };

    const crPrompt = buildChatSystemPrompt(baseCr, "en");
    assert.equal(crPrompt.includes("CONVERSATIONAL PERSONA (CR)"), true);
    assert.equal(crPrompt.includes("male-style"), true);
    assert.equal(crPrompt.includes("Payment Account Numbers"), true);

    const grPrompt = buildChatSystemPrompt(
      {
        ...baseCr,
        staff: { ...baseCr.staff, userId: "gr-1", fullName: "Ayesha Khan", role: "gr" },
      },
      "en"
    );
    assert.equal(grPrompt.includes("CONVERSATIONAL PERSONA (GR)"), true);
    assert.equal(grPrompt.includes("female-style"), true);

    const passesOffPrompt = buildChatSystemPrompt(
      {
        ...baseCr,
        event: { ...baseCr.event, crPassesEnabled: false },
      },
      "en"
    );
    assert.equal(passesOffPrompt.includes("Passes tab is currently OFF by the Admin"), true);
  });

  it("strips internal flags, key=value tokens, and code backticks while preserving Reg IDs and amounts", () => {
    const dirty =
      "Hello! Right now passesTab=false and isLocked=true (`crPassesEnabled`). Student **REG-2026-041** paid **2,000 PKR** and remainingDuePkr is **4,000 PKR**.";
    const cleaned = sanitizeHumanAiReply(dirty);
    assert.equal(cleaned.includes("passesTab=false"), false);
    assert.equal(cleaned.includes("isLocked=true"), false);
    assert.equal(cleaned.includes("crPassesEnabled"), false);
    assert.equal(cleaned.includes("remainingDuePkr"), false);
    assert.equal(cleaned.includes("REG-2026-041"), true);
    assert.equal(cleaned.includes("2,000 PKR"), true);
    assert.equal(cleaned.includes("4,000 PKR"), true);
  });
});
