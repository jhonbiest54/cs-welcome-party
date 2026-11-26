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

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3000";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PASS_SECRET = process.env.PASS_SECRET || "dev-secret";

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing Supabase env vars in .env.local");
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// 1x1 transparent PNG
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
  console.log("OK", msg);
}

const randSuffix = crypto.randomInt(1000, 9999);
const cashRegId = `AWKUM-CS-2026-T${randSuffix}`;
const cashPhone = `0399${String(randSuffix).padStart(7, "0")}`;
const resubmitRegId = `AWKUM-CS-2026-R${randSuffix}`;
const resubmitPhone = `0398${String(randSuffix).padStart(7, "0")}`;

const createdIds = [];
const uploadedPhotos = [];
const uploadedReceipts = [];
let tempStaffUserId = null;

async function cleanup() {
  if (createdIds.length > 0) {
    await admin.from("passes").delete().in("registration_id", createdIds);
    await admin.from("registrations").delete().in("id", createdIds);
  }
  if (tempStaffUserId) {
    await admin.from("staff_profiles").delete().eq("user_id", tempStaffUserId);
    await admin.auth.admin.deleteUser(tempStaffUserId);
  }
  if (uploadedPhotos.length > 0) {
    await admin.storage.from("photos").remove(uploadedPhotos);
  }
  if (uploadedReceipts.length > 0) {
    await admin.storage.from("receipts").remove(uploadedReceipts);
  }
}

try {
  // Find or create temporary staff_profiles row for cash collected_by_staff_id
  let { data: staffRow } = await admin
    .from("staff_profiles")
    .select("user_id")
    .limit(1)
    .maybeSingle();

  if (!staffRow) {
    const { data: createdUser, error: uErr } =
      await admin.auth.admin.createUser({
        email: `verify-phase5-${randSuffix}@example.com`,
        password: "VerifyPhase5!Password123",
        email_confirm: true,
      });
    if (uErr || !createdUser.user) throw uErr;
    tempStaffUserId = createdUser.user.id;
    const { error: spErr } = await admin.from("staff_profiles").insert({
      user_id: tempStaffUserId,
      email: `verify-phase5-${randSuffix}@example.com`,
      full_name: "Verify Phase5 Staff",
      role: "cr",
      assigned_program: "bscs",
      assigned_semester: 3,
      assigned_section: "A",
      onboarding_status: "active",
      active: true,
    });
    if (spErr) throw spErr;
    staffRow = { user_id: tempStaffUserId };
  }

  // Seed cash student (missing photo)
  const { data: cashRow, error: cashErr } = await admin
    .from("registrations")
    .insert({
      reg_id: cashRegId,
      full_name: "Phase Five Cash Student",
      normalized_name: "phase five cash student",
      phone: cashPhone,
      program: "bscs",
      semester: 3,
      section: "A",
      pay_method: "cash",
      collected_by_staff_id: staffRow.user_id,
      amount: 2000,
      status: "pending",
      photo_path: null,
      agreed_terms: true,
    })
    .select("*")
    .single();
  if (cashErr) throw cashErr;
  createdIds.push(cashRow.id);

  // Fetch an active payment account for the resubmit online test row
  const { data: payAcc } = await admin
    .from("payment_accounts")
    .select("id")
    .eq("active", true)
    .limit(1)
    .single();
  if (!payAcc) throw new Error("No active payment_accounts row found");

  // Seed resubmit online student
  const { data: resubRow, error: resubErr } = await admin
    .from("registrations")
    .insert({
      reg_id: resubmitRegId,
      full_name: "Phase Five Resubmit Student",
      normalized_name: "phase five resubmit student",
      phone: resubmitPhone,
      program: "bsai",
      semester: 5,
      section: "A",
      pay_method: "easypaisa",
      paid_to_account_id: payAcc.id,
      trx_id: `1112223${randSuffix}`,
      payer_name: "Old Sender",
      payer_ref: "1234",
      amount: 2000,
      status: "resubmit",
      reject_reason: "Blurry receipt, please re-upload",
      photo_path: "online/seed-photo.png",
      receipt_path: "online/seed-test.png",
      agreed_terms: true,
    })
    .select("*")
    .single();
  if (resubErr) throw resubErr;
  createdIds.push(resubRow.id);

  // 1. Wrong phone must return generic 404
  const badStatus = await fetch(`${BASE_URL}/api/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ regId: cashRegId, phone: "03000000000" }),
  });
  const badStatusJson = await badStatus.json();
  assert(
    badStatus.status === 404 && !JSON.stringify(badStatusJson).includes(cashRegId),
    "status: wrong mobile returns generic 404 with zero data leak"
  );

  // 2. Recover ID: wrong name -> 404, exact name -> regId
  const badRecover = await fetch(`${BASE_URL}/api/recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fullName: "Wrong Name", phone: cashPhone }),
  });
  assert(badRecover.status === 404, "recover: wrong name blocked (404)");

  const goodRecover = await fetch(`${BASE_URL}/api/recover`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fullName: "  Phase Five Cash Student ",
      phone: cashPhone,
    }),
  });
  const goodRecoverJson = await goodRecover.json();
  assert(
    goodRecover.status === 200 && goodRecoverJson.regId === cashRegId,
    `recover: exact name + phone recovered ${goodRecoverJson.regId}`
  );

  // 3. Status lookup for cash student -> hasPhoto=false
  const lookup1 = await fetch(`${BASE_URL}/api/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ regId: cashRegId, phone: cashPhone }),
  });
  const lookup1Json = await lookup1.json();
  assert(
    lookup1.status === 200 &&
      lookup1Json.registration?.hasPhoto === false &&
      lookup1Json.registration?.pass === null,
    "status: cash student shows hasPhoto=false and pass=null"
  );

  // 4. Upload missing portrait photo
  const photoForm = new FormData();
  photoForm.append("regId", cashRegId);
  photoForm.append("phone", cashPhone);
  photoForm.append(
    "file",
    new File([TINY_PNG], "portrait.png", { type: "image/png" })
  );
  const photoRes = await fetch(`${BASE_URL}/api/status/photo`, {
    method: "POST",
    body: photoForm,
  });
  const photoJson = await photoRes.json();
  assert(
    photoRes.status === 200 &&
      photoJson.registration?.hasPhoto === true &&
      typeof photoJson.registration?.photoUrl === "string",
    "status/photo: uploaded portrait and returned signed URL"
  );

  const { data: refreshedCash } = await admin
    .from("registrations")
    .select("photo_path")
    .eq("id", cashRow.id)
    .single();
  if (refreshedCash?.photo_path) uploadedPhotos.push(refreshedCash.photo_path);

  // 5. Resubmit flow
  const resubForm = new FormData();
  resubForm.append("regId", resubmitRegId);
  resubForm.append("phone", resubmitPhone);
  resubForm.append("trxId", `#9998887${randSuffix}`);
  resubForm.append("payerName", "Updated Sender");
  resubForm.append("payerRef", "5678");
  resubForm.append(
    "photo",
    new File([TINY_PNG], "resub-photo.png", { type: "image/png" })
  );
  resubForm.append(
    "receipt",
    new File([TINY_PNG], "resub-receipt.png", { type: "image/png" })
  );
  const resubRes = await fetch(`${BASE_URL}/api/status/resubmit`, {
    method: "POST",
    body: resubForm,
  });
  const resubJson = await resubRes.json();
  assert(
    resubRes.status === 200 &&
      resubJson.registration?.status === "pending" &&
      resubJson.registration?.rejectReason === null &&
      resubJson.registration?.trxId === `9998887${randSuffix}`,
    "status/resubmit: stripped #, uploaded files, reset status=pending"
  );

  const { data: refreshedResub } = await admin
    .from("registrations")
    .select("photo_path, receipt_path")
    .eq("id", resubRow.id)
    .single();
  if (refreshedResub?.photo_path) uploadedPhotos.push(refreshedResub.photo_path);
  if (refreshedResub?.receipt_path)
    uploadedReceipts.push(refreshedResub.receipt_path);

  // 6. Approved student receives QR pass preview
  const passHash = crypto
    .createHmac("sha256", PASS_SECRET)
    .update(`${cashRegId}:PHASE FIVE CASH STUDENT:0123456789abcdef`)
    .digest("hex");

  await admin
    .from("registrations")
    .update({ status: "approved", verified_at: new Date().toISOString() })
    .eq("id", cashRow.id);
  await admin.from("passes").insert({
    registration_id: cashRow.id,
    pass_hash: passHash,
    card_version: 1,
  });

  const approvedRes = await fetch(`${BASE_URL}/api/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ regId: cashRegId, phone: cashPhone }),
  });
  const approvedJson = await approvedRes.json();
  assert(
    approvedRes.status === 200 &&
      approvedJson.registration?.status === "approved" &&
      approvedJson.registration?.pass?.qrDataUrl?.startsWith("data:image/png;base64,"),
    "status: approved student receives interactive QR pass payload"
  );

  console.log("PHASE 5 VERIFICATION PASSED!");
} finally {
  await cleanup();
}
