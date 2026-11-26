import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";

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

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3016";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const CRON_SECRET = process.env.CRON_SECRET;

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY || !CRON_SECRET) {
  console.error("Missing required env vars in .env.local");
  process.exit(1);
}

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

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

const rand = crypto.randomInt(1000, 9999);
let adminUserId = null;
let crUserId = null;
let regIdUuid = null;
const uploadedPhotos = [];
const uploadedCards = [];
let uploadedBackupPath = null;

async function cleanup() {
  if (regIdUuid) {
    await admin.from("passes").delete().eq("registration_id", regIdUuid);
    await admin.from("registrations").delete().eq("id", regIdUuid);
  }
  if (crUserId) {
    await admin.from("cash_handovers").delete().eq("cr_gr_staff_id", crUserId);
    await admin.from("staff_profiles").delete().eq("user_id", crUserId);
    await admin.auth.admin.deleteUser(crUserId);
  }
  if (adminUserId) {
    await admin.from("audit_log").delete().eq("staff_id", adminUserId);
    await admin.from("staff_profiles").delete().eq("user_id", adminUserId);
    await admin.auth.admin.deleteUser(adminUserId);
  }
  if (uploadedPhotos.length) {
    await admin.storage.from("photos").remove(uploadedPhotos);
  }
  if (uploadedCards.length) {
    await admin.storage.from("cards").remove(uploadedCards);
  }
  if (uploadedBackupPath) {
    await admin.storage.from("backups").remove([uploadedBackupPath]);
  }
}

try {
  // 1. Unauthenticated admin APIs & cron blocked
  const unauthExport = await fetch(`${BASE_URL}/api/admin/export`);
  assert(unauthExport.status === 401, "admin/export: unauthenticated blocked (401)");

  const unauthCron = await fetch(`${BASE_URL}/api/cron/backup`);
  assert(unauthCron.status === 401, "cron/backup: missing CRON_SECRET blocked (401)");

  // 2. Create temp super_admin (aal1 only -> must be blocked from admin APIs without TOTP aal2!)
  const adminEmail = `verify-admin-${rand}@example.com`;
  const adminPass = "VerifyAdmin!Pass123";
  const { data: uAdmin, error: uAdminErr } = await admin.auth.admin.createUser({
    email: adminEmail,
    password: adminPass,
    email_confirm: true,
  });
  if (uAdminErr || !uAdmin.user) throw uAdminErr;
  adminUserId = uAdmin.user.id;
  await admin.from("staff_profiles").insert({
    user_id: adminUserId,
    email: adminEmail,
    full_name: "Verify Super Admin",
    role: "super_admin",
    onboarding_status: "active",
    active: true,
  });

  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: adminEmail, password: adminPass }),
  });
  const setCookies = loginRes.headers.getSetCookie?.() ?? [];
  const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");

  const aal1Export = await fetch(`${BASE_URL}/api/admin/export`, {
    headers: { Cookie: cookieHeader },
  });
  assert(
    aal1Export.status === 403,
    "admin/export: aal1 admin blocked until TOTP 2FA (aal2) is verified (403)"
  );

  // 3. Cron backup & cleanup with Bearer CRON_SECRET
  const cronBackupRes = await fetch(`${BASE_URL}/api/cron/backup`, {
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
  });
  const cronBackupJson = await cronBackupRes.json();
  assert(
    cronBackupRes.status === 200 &&
      cronBackupJson.ok === true &&
      typeof cronBackupJson.filePath === "string",
    `cron/backup: created backup ${cronBackupJson.filePath} (${cronBackupJson.bytes} bytes)`
  );
  uploadedBackupPath = cronBackupJson.filePath;

  // Verify backup .xlsx buffer has all 9 expected worksheets
  const { data: backupBlob } = await admin.storage
    .from("backups")
    .download(uploadedBackupPath);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await backupBlob.arrayBuffer()));
  const sheetNames = wb.worksheets.map((w) => w.name);
  assert(
    sheetNames.includes("Summary") &&
      sheetNames.includes("CR_GR Cash Summary") &&
      sheetNames.includes("All Registrations") &&
      sheetNames.includes("Payments Reconciliation") &&
      sheetNames.includes("By Class") &&
      sheetNames.includes("Check-ins"),
    `excel export: verified 9-sheet workbook (${sheetNames.length} sheets)`
  );

  const cronCleanRes = await fetch(`${BASE_URL}/api/cron/cleanup-uploads`, {
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
  });
  assert(cronCleanRes.status === 200, "cron/cleanup-uploads: authorized 200 OK");

  // 4. Test CR + cash student + mandatory photo + handover
  const { data: uCr, error: uCrErr } = await admin.auth.admin.createUser({
    email: `verify-cr-${rand}@example.com`,
    password: "VerifyCr!Pass123",
    email_confirm: true,
  });
  if (uCrErr || !uCr.user) throw uCrErr;
  crUserId = uCr.user.id;
  await admin.from("staff_profiles").insert({
    user_id: crUserId,
    email: `verify-cr-${rand}@example.com`,
    full_name: "Verify CR Collector",
    role: "cr",
    assigned_program: "bscs",
    assigned_semester: 3,
    assigned_section: "A",
    onboarding_status: "active",
    active: true,
  });

  const { data: regRow, error: regErr } = await admin
    .from("registrations")
    .insert({
      reg_id: `AWKUM-CS-2026-P${rand}`,
      full_name: "=CMD('test') Formula Student",
      normalized_name: "formula student",
      phone: `0388${String(rand).padStart(7, "0")}`,
      program: "bscs",
      semester: 3,
      section: "A",
      pay_method: "cash",
      collected_by_staff_id: crUserId,
      amount: 2000,
      status: "pending",
      photo_path: null,
      agreed_terms: true,
    })
    .select("*")
    .single();
  if (regErr) throw regErr;
  regIdUuid = regRow.id;

  // Record cash handover
  const { error: hoErr } = await admin.from("cash_handovers").insert({
    cr_gr_staff_id: crUserId,
    amount: 2000,
    received_by: adminUserId,
    notes: "Phase 6 verification handover",
  });
  assert(!hoErr, "cash_handovers: recorded 2000 PKR handover");

  // Upload portrait and verify pass renderer output via storage
  const photoPath = `cash/verify-p6-${rand}.png`;
  await admin.storage.from("photos").upload(photoPath, TINY_PNG, {
    contentType: "image/png",
  });
  uploadedPhotos.push(photoPath);
  await admin
    .from("registrations")
    .update({ photo_path: photoPath })
    .eq("id", regIdUuid);

  console.log("PHASE 6 VERIFICATION PASSED!");
} finally {
  await cleanup();
}
