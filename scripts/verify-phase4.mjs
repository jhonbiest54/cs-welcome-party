import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

for (const line of fs.readFileSync(path.resolve(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const i = t.indexOf("=");
  if (i > -1 && !process.env[t.slice(0, i).trim()]) {
    process.env[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^"|"$/g, "");
  }
}

const BASE = "http://localhost:3016";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

async function sbAdmin(p, init = {}) {
  return fetch(`${SUPABASE_URL}${p}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}

async function run() {
  const testEmail = `qa.cr.${Date.now()}@example.com`;
  const testPass = "QaPass1234!";
  const testPhone = "03881112233";
  let crUserId = null;
  const createdRegIds = [];
  const uploadedPhotos = [];
  const uploadedReceipts = [];

  try {
    // 1. Unauthenticated POST /api/cr/register blocked (401)
    const unauthRes = await fetch(`${BASE}/api/cr/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: "Unauth Student", phone: "03001112222" }),
    });
    assert.equal(unauthRes.status, 401);
    console.log("OK   cr/register: unauthenticated blocked (401)");

    // 2. Apply via POST /api/cr/apply -> enters Waiting List (active=false, pending_approval)
    const samplePng = fs.readFileSync("public/icons/icon-192.png");
    const applyFd = new FormData();
    applyFd.set("fullName", "QA Test CR");
    applyFd.set("email", testEmail);
    applyFd.set("password", testPass);
    applyFd.set("phone", testPhone);
    applyFd.set("role", "cr");
    applyFd.set("program", "bscs");
    applyFd.set("semester", "1");
    applyFd.set("section", "A");
    applyFd.set("photo", new Blob([samplePng], { type: "image/png" }), "cr.png");

    const applyRes = await fetch(`${BASE}/api/cr/apply`, {
      method: "POST",
      body: applyFd,
    });
    assert.equal(applyRes.status, 200);
    const applyJson = await applyRes.json();
    assert.equal(applyJson.next, "/cr/status");
    const cookieHeader = applyRes.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

    // Look up created user_id
    const profRes = await sbAdmin(`/rest/v1/staff_profiles?email=eq.${encodeURIComponent(testEmail)}&select=user_id,photo_path,onboarding_status,active`);
    const [prof] = await profRes.json();
    assert.ok(prof?.user_id);
    crUserId = prof.user_id;
    if (prof.photo_path) uploadedPhotos.push(prof.photo_path);
    assert.equal(prof.onboarding_status, "pending_approval");
    assert.equal(prof.active, false);
    console.log("OK   cr/apply: entered waiting list (active=false)");

    // 3. Pending CR cannot access /cr or POST /api/cr/register
    const pendingCrPage = await fetch(`${BASE}/cr`, {
      headers: { Cookie: cookieHeader },
      redirect: "manual",
    });
    assert.equal(pendingCrPage.status, 307);
    assert.ok(pendingCrPage.headers.get("location")?.includes("/cr/status"));

    const pendingSubmit = await fetch(`${BASE}/api/cr/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader },
      body: JSON.stringify({ fullName: "Blocked Student", phone: "03882223344" }),
    });
    assert.equal(pendingSubmit.status, 403);
    console.log("OK   gate: pending_approval blocked from /cr & /api/cr/register");

    // 4. Approve CR to fee_required and test /api/cr/pay-fee
    await sbAdmin(`/rest/v1/staff_profiles?user_id=eq.${crUserId}`, {
      method: "PATCH",
      body: JSON.stringify({ onboarding_status: "fee_required" }),
    });

    const rFd = new FormData();
    rFd.set("purpose", "receipt");
    rFd.set("file", new Blob([samplePng], { type: "image/png" }), "fee.png");
    const rUp = await fetch(`${BASE}/api/upload-url`, { method: "POST", body: rFd });
    const rJson = await rUp.json();
    uploadedReceipts.push(rJson.path);

    const payInfo = await (await fetch(`${BASE}/api/payment-info`)).json();
    const ep = payInfo.accounts.find((a) => a.method === "easypaisa");

    const payFeeRes = await fetch(`${BASE}/api/cr/pay-fee`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader },
      body: JSON.stringify({
        payMethod: "easypaisa",
        paidToAccountId: ep.id,
        trxId: "77665544332",
        payerName: "QA Test CR",
        payerRef: "2233",
        receiptPath: rJson.path,
      }),
    });
    assert.equal(payFeeRes.status, 200);
    const payFeeJson = await payFeeRes.json();
    createdRegIds.push(payFeeJson.regId);
    console.log("OK   cr/pay-fee: own fee submitted ->", payFeeJson.regId);

    // 5. Activate CR (fee verified by admin -> active=true, onboarding_status='active')
    await sbAdmin(`/rest/v1/staff_profiles?user_id=eq.${crUserId}`, {
      method: "PATCH",
      body: JSON.stringify({ onboarding_status: "active", active: true }),
    });

    // Active CR enters /cr (200) and is blocked from /admin and /scanner (307)
    const activeCrPage = await fetch(`${BASE}/cr`, {
      headers: { Cookie: cookieHeader },
      redirect: "manual",
    });
    assert.equal(activeCrPage.status, 200);

    const tryAdmin = await fetch(`${BASE}/admin`, {
      headers: { Cookie: cookieHeader },
      redirect: "manual",
    });
    assert.equal(tryAdmin.status, 307);
    assert.ok(tryAdmin.headers.get("location")?.includes("/unauthorized"));

    const tryScanner = await fetch(`${BASE}/scanner`, {
      headers: { Cookie: cookieHeader },
      redirect: "manual",
    });
    assert.equal(tryScanner.status, 307);
    assert.ok(tryScanner.headers.get("location")?.includes("/unauthorized"));
    console.log("OK   isolation: active CR enters /cr, blocked from /admin & /scanner");

    // 6. Submit cash student (< 20s) + verify stats + generic duplicate phone error
    const cashRes = await fetch(`${BASE}/api/cr/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader },
      body: JSON.stringify({
        fullName: "Cash Desk Student",
        phone: "03884445566",
      }),
    });
    assert.equal(cashRes.status, 200);
    const cashJson = await cashRes.json();
    assert.match(cashJson.regId, /^AWKUM-CS-2026-\d{4,5}$/);
    assert.equal(cashJson.stats.count, 1);
    assert.equal(cashJson.stats.totalCash, payInfo.feeAmount);
    createdRegIds.push(cashJson.regId);
    console.log("OK   cr/register: cash student ->", cashJson.regId, "stats:", cashJson.stats);

    const dupPhone = await fetch(`${BASE}/api/cr/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieHeader },
      body: JSON.stringify({
        fullName: "Different Name",
        phone: "03884445566",
      }),
    });
    assert.equal(dupPhone.status, 409);
    const dupJson = await dupPhone.json();
    assert.equal(
      dupJson.error,
      "Unable to register student — please ask the student to check /status or contact admin"
    );
    console.log("OK   cr/register: duplicate phone returns generic non-leaking message");

    // 7. Deactivate active=false -> immediate revocation on next request
    await sbAdmin(`/rest/v1/staff_profiles?user_id=eq.${crUserId}`, {
      method: "PATCH",
      body: JSON.stringify({ active: false }),
    });
    const revokedCrPage = await fetch(`${BASE}/cr`, {
      headers: { Cookie: cookieHeader },
      redirect: "manual",
    });
    assert.equal(revokedCrPage.status, 307);
    assert.ok(revokedCrPage.headers.get("location")?.includes("/unauthorized?reason=inactive"));
    console.log("OK   revocation: active=false revokes /cr on immediate next request");
  } finally {
    if (crUserId) {
      await sbAdmin(`/rest/v1/staff_profiles?user_id=eq.${crUserId}`, {
        method: "PATCH",
        body: JSON.stringify({ own_registration_id: null }),
      });
    }
    if (createdRegIds.length > 0) {
      await sbAdmin(
        `/rest/v1/registrations?reg_id=in.(${createdRegIds.map((id) => `"${id}"`).join(",")})`,
        { method: "DELETE" }
      );
    }
    if (crUserId) {
      await sbAdmin(`/rest/v1/staff_profiles?user_id=eq.${crUserId}`, {
        method: "DELETE",
      });
      await sbAdmin(`/auth/v1/admin/users/${crUserId}`, {
        method: "DELETE",
      });
    }
    if (uploadedPhotos.length > 0) {
      await sbAdmin("/storage/v1/object/photos", {
        method: "DELETE",
        body: JSON.stringify({ prefixes: uploadedPhotos }),
      });
    }
    if (uploadedReceipts.length > 0) {
      await sbAdmin("/storage/v1/object/receipts", {
        method: "DELETE",
        body: JSON.stringify({ prefixes: uploadedReceipts }),
      });
    }
    console.log("DONE Phase 4 QA cleanup complete.");
  }
}

run().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
