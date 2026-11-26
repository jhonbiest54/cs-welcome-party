import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnvLocal();

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3017";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PASS_SECRET = process.env.PASS_SECRET || "dev-secret";

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
  console.log("OK", msg);
}

const rand = crypto.randomInt(1000, 9999);
let scannerUserId = null;
let originalScannerEnabled = null;
const regUuids = [];

async function cleanup() {
  if (originalScannerEnabled !== null) {
    await admin
      .from("event_settings")
      .update({ scanner_enabled: originalScannerEnabled })
      .eq("id", 1);
  }
  if (regUuids.length) {
    await admin.from("scan_logs").delete().in("registration_id", regUuids);
    await admin.from("passes").delete().in("registration_id", regUuids);
    await admin.from("registrations").delete().in("id", regUuids);
  }
  if (scannerUserId) {
    await admin.from("scan_logs").delete().eq("staff_id", scannerUserId);
    await admin.from("staff_profiles").delete().eq("user_id", scannerUserId);
    await admin.auth.admin.deleteUser(scannerUserId);
  }
}

try {
  // 1. Unauthenticated blocked
  const unauthScan = await fetch(`${BASE_URL}/api/scan`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ passHash: "a".repeat(64) }),
  });
  assert(unauthScan.status === 401, "scan: unauthenticated blocked (401)");

  // 2. Create temp scanner account
  const scannerEmail = `verify-scanner-${rand}@example.com`;
  const scannerPass = "VerifyScanner!Pass123";
  const { data: uScan, error: uErr } = await admin.auth.admin.createUser({
    email: scannerEmail,
    password: scannerPass,
    email_confirm: true,
  });
  if (uErr || !uScan.user) throw uErr;
  scannerUserId = uScan.user.id;
  await admin.from("staff_profiles").insert({
    user_id: scannerUserId,
    email: scannerEmail,
    full_name: "Verify Gate Scanner",
    role: "scanner",
    onboarding_status: "active",
    active: true,
  });

  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: scannerEmail, password: scannerPass }),
  });
  const cookieHeader = (loginRes.headers.getSetCookie?.() ?? [])
    .map((c) => c.split(";")[0])
    .join("; ");
  assert(loginRes.status === 200, "scanner: logged in cleanly");

  const { data: cfg } = await admin
    .from("event_settings")
    .select("scanner_enabled")
    .eq("id", 1)
    .single();
  originalScannerEnabled = Boolean(cfg?.scanner_enabled);
  if (!originalScannerEnabled) {
    const disabledRes = await fetch(`${BASE_URL}/api/scanner/manifest`, {
      headers: { Cookie: cookieHeader },
    });
    assert(
      disabledRes.status === 403,
      "scanner_enabled=false: blocked with 403"
    );
    await admin
      .from("event_settings")
      .update({ scanner_enabled: true })
      .eq("id", 1);
  }

  // 3. Seed 3 approved photo-complete passes
  const { data: payAcc } = await admin
    .from("payment_accounts")
    .select("id")
    .eq("active", true)
    .limit(1)
    .single();

  const hashes = [];
  for (let i = 1; i <= 3; i++) {
    const regId = `AWKUM-CS-2026-S${rand}${i}`;
    const { data: r, error: rErr } = await admin
      .from("registrations")
      .insert({
        reg_id: regId,
        full_name: `Scanner Test Student ${i}`,
        normalized_name: `scanner test student ${i}`,
        phone: `0366${String(rand).padStart(6, "0")}${i}`,
        program: "bscs",
        semester: 3,
        section: "A",
        pay_method: "easypaisa",
        paid_to_account_id: payAcc.id,
        trx_id: `777${rand}${i}888`,
        payer_name: "Test",
        payer_ref: "1234",
        amount: 2000,
        status: "approved",
        photo_path: "online/seed-photo.png",
        receipt_path: "online/seed-receipt.png",
        agreed_terms: true,
      })
      .select("id")
      .single();
    if (rErr) throw rErr;
    regUuids.push(r.id);
    const passHash = crypto
      .createHmac("sha256", PASS_SECRET)
      .update(`${regId}:SCANNER TEST STUDENT ${i}:0123456789abcdef`)
      .digest("hex");
    hashes.push({ regId, passHash });
    await admin.from("passes").insert({
      registration_id: r.id,
      pass_hash: passHash,
      card_version: 1,
    });
  }

  // 4. Manifest returns full 64-char sha256(pass_hash), never raw pass_hash
  const manRes = await fetch(`${BASE_URL}/api/scanner/manifest`, {
    headers: { Cookie: cookieHeader },
  });
  const manJson = await manRes.json();
  const expectedSha = crypto
    .createHash("sha256")
    .update(hashes[0].passHash)
    .digest("hex");
  const foundInMan = (manJson.items || []).find(
    (it) => it.tokenSha256 === expectedSha
  );
  assert(
    manRes.status === 200 &&
      Boolean(foundInMan) &&
      !JSON.stringify(manJson).includes(hashes[0].passHash),
    "manifest: returns full 64-char sha256(pass_hash) without leaking raw pass_hash"
  );

  // 5. First scan VALID, second scan DUPLICATE
  const s1 = await fetch(`${BASE_URL}/api/scan`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ passHash: hashes[0].passHash, mode: "CHECKIN" }),
  });
  const s1Json = await s1.json();
  assert(s1Json.verdict?.result === "VALID", "scan: first check-in returns VALID");

  const s2 = await fetch(`${BASE_URL}/api/scan`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ passHash: hashes[0].passHash, mode: "CHECKIN" }),
  });
  const s2Json = await s2.json();
  assert(
    s2Json.verdict?.result === "DUPLICATE",
    "scan: second check-in returns DUPLICATE"
  );

  // 6. Simultaneous dual-phone check-in race -> exactly 1 VALID and 1 DUPLICATE
  const [raceA, raceB] = await Promise.all([
    fetch(`${BASE_URL}/api/scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader },
      body: JSON.stringify({ passHash: hashes[1].passHash, mode: "CHECKIN" }),
    }).then((r) => r.json()),
    fetch(`${BASE_URL}/api/scan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader },
      body: JSON.stringify({ passHash: hashes[1].passHash, mode: "CHECKIN" }),
    }).then((r) => r.json()),
  ]);
  const raceResults = [raceA.verdict?.result, raceB.verdict?.result].sort();
  assert(
    raceResults[0] === "DUPLICATE" && raceResults[1] === "VALID",
    "concurrency: simultaneous dual-phone scans allow exactly 1 VALID and 1 DUPLICATE"
  );

  // 7. Offline sync with true past timestamp + idempotent retry
  const offlineId = crypto.randomUUID();
  const pastIso = new Date(Date.now() - 120000).toISOString();
  const sync1 = await fetch(`${BASE_URL}/api/scan/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({
      scans: [
        {
          passHash: hashes[2].passHash,
          mode: "CHECKIN",
          clientScanId: offlineId,
          scannedAt: pastIso,
        },
      ],
    }),
  }).then((r) => r.json());
  const sync2 = await fetch(`${BASE_URL}/api/scan/sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({
      scans: [
        {
          passHash: hashes[2].passHash,
          mode: "CHECKIN",
          clientScanId: offlineId,
          scannedAt: pastIso,
        },
      ],
    }),
  }).then((r) => r.json());

  assert(
    sync1.results?.[0]?.result === "VALID" &&
      sync2.results?.[0]?.result === "ALREADY_SYNCED",
    "scan/sync: offline sync checks in once and returns ALREADY_SYNCED idempotently on retry"
  );

  console.log("PHASE 7 VERIFICATION PASSED!");
} finally {
  await cleanup();
}
