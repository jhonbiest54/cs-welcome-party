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

const BASE = "http://localhost:3015";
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
  const createdRegIds = [];
  const uploadedPhotos = [];
  const uploadedReceipts = [];

  try {
    // 1. GET /api/payment-info
    const payRes = await fetch(`${BASE}/api/payment-info`);
    assert.equal(payRes.status, 200);
    const payJson = await payRes.json();
    assert.ok(payJson.feeAmount > 0);
    const epAccount = payJson.accounts.find((a) => a.method === "easypaisa");
    assert.ok(epAccount, "Active Easypaisa account must exist");
    console.log("OK   payment-info:", payJson.feeAmount, "PKR,", payJson.accounts.length, "accounts");

    // 2. Spoofed magic bytes rejected
    const spoofFd = new FormData();
    spoofFd.set("purpose", "photo");
    spoofFd.set("file", new Blob(["not an image"], { type: "image/png" }), "fake.png");
    const spoofRes = await fetch(`${BASE}/api/upload-url`, { method: "POST", body: spoofFd });
    assert.equal(spoofRes.status, 400);
    console.log("OK   upload-url: spoofed non-image rejected (400)");

    // 3. Valid PNG uploads to private buckets
    const samplePng = fs.readFileSync("public/icons/icon-192.png");
    const pFd = new FormData();
    pFd.set("purpose", "photo");
    pFd.set("file", new Blob([samplePng], { type: "image/png" }), "p.png");
    const pUp = await fetch(`${BASE}/api/upload-url`, { method: "POST", body: pFd });
    assert.equal(pUp.status, 200);
    const pJson = await pUp.json();
    uploadedPhotos.push(pJson.path);

    const rFd = new FormData();
    rFd.set("purpose", "receipt");
    rFd.set("file", new Blob([samplePng], { type: "image/png" }), "r.png");
    const rUp = await fetch(`${BASE}/api/upload-url`, { method: "POST", body: rFd });
    assert.equal(rUp.status, 200);
    const rJson = await rUp.json();
    uploadedReceipts.push(rJson.path);
    console.log("OK   upload-url: private uploads ok ->", pJson.path, rJson.path);

    // Confirm public unauthenticated object fetch is blocked
    const pubObj = await fetch(`${SUPABASE_URL}/storage/v1/object/public/photos/${pJson.path}`);
    assert.ok(!pubObj.ok, "Private bucket object must not be publicly readable");
    console.log("OK   storage: private bucket blocks unauthenticated fetch -> HTTP", pubObj.status);

    // 4. Fee mismatch 409 check
    const testPhone1 = "03990001122";
    const testTrx = "99887766554";
    const basePayload = {
      fullName: "Phase Three Test Student",
      phone: testPhone1,
      email: "phase3test@example.com",
      program: "bscs",
      semester: 1,
      section: "A",
      photoPath: pJson.path,
      payMethod: "easypaisa",
      paidToAccountId: epAccount.id,
      trxId: `#${testTrx}`,
      payerName: "Test Payer",
      payerRef: "1122",
      receiptPath: rJson.path,
      expectedFee: payJson.feeAmount,
      agreedTerms: true,
    };

    const mismatchRes = await fetch(`${BASE}/api/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...basePayload, expectedFee: payJson.feeAmount - 500 }),
    });
    assert.equal(mismatchRes.status, 409);
    console.log("OK   register: fee mismatch blocked (409)");

    // 5. Happy path registration
    const okRes = await fetch(`${BASE}/api/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(basePayload),
    });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.match(okJson.regId, /^AWKUM-CS-2026-\d{4,5}$/);
    createdRegIds.push(okJson.regId);
    console.log("OK   register: created ->", okJson.regId);

    // 6. Active duplicate phone blocked (409)
    const dupPhoneRes = await fetch(`${BASE}/api/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...basePayload, trxId: "11223344556" }),
    });
    assert.equal(dupPhoneRes.status, 409);
    console.log("OK   register: active duplicate phone blocked (409)");

    // 7. Active duplicate TRX blocked (409)
    const dupTrxRes = await fetch(`${BASE}/api/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...basePayload, phone: "03990003344" }),
    });
    assert.equal(dupTrxRes.status, 409);
    console.log("OK   register: active duplicate TRX blocked (409)");

    // 8. Mark first registration 'rejected' and verify TRX ID reuse succeeds!
    await sbAdmin(`/rest/v1/registrations?reg_id=eq.${encodeURIComponent(okJson.regId)}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "rejected", reject_reason: "Test rejection" }),
    });

    const reuseRes = await fetch(`${BASE}/api/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...basePayload, phone: "03990003344" }),
    });
    assert.equal(reuseRes.status, 200);
    const reuseJson = await reuseRes.json();
    createdRegIds.push(reuseJson.regId);
    console.log("OK   register: rejected student reused TRX ID ->", reuseJson.regId);
  } finally {
    // Cleanup synthetic test records and storage objects
    if (createdRegIds.length > 0) {
      await sbAdmin(
        `/rest/v1/registrations?reg_id=in.(${createdRegIds.map((id) => `"${id}"`).join(",")})`,
        { method: "DELETE" }
      );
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
    console.log("DONE cleanup complete.");
  }
}

run().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
