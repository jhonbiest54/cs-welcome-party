import fs from "node:fs";
import path from "node:path";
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

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3018";
const DIST_DIR = process.env.NEXT_DIST_DIR || ".next-qa";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
  console.log("OK", msg);
}

// 1. Verify zero server secrets in client JS chunks
const staticChunksDir = path.resolve(process.cwd(), DIST_DIR, "static", "chunks");
assert(fs.existsSync(staticChunksDir), `client bundle dir exists: ${staticChunksDir}`);

const secretsToCheck = [
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  process.env.PASS_SECRET,
  process.env.CRON_SECRET,
  process.env.UPSTASH_REDIS_REST_TOKEN,
  process.env.TURNSTILE_SECRET_KEY,
].filter((s) => Boolean(s && s.length >= 12));

function walkJs(dir) {
  let files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files = files.concat(walkJs(full));
    else if (entry.name.endsWith(".js")) files.push(full);
  }
  return files;
}

const chunkFiles = walkJs(staticChunksDir);
for (const file of chunkFiles) {
  const content = fs.readFileSync(file, "utf8");
  for (const secret of secretsToCheck) {
    if (content.includes(secret)) {
      console.error("CRITICAL SECRET LEAK in client chunk:", file);
      process.exit(1);
    }
  }
}
console.log(`OK client bundle: scanned ${chunkFiles.length} JS chunks — zero secrets leaked`);

// 2. Verify Supabase anon cannot read tables or call verify_pass
const anon = createClient(SUPABASE_URL, ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const tables = [
  "staff_allowlist",
  "staff_profiles",
  "payment_accounts",
  "event_settings",
  "registrations",
  "cash_handovers",
  "passes",
  "scan_logs",
  "audit_log",
];

for (const table of tables) {
  const { data, error } = await anon.from(table).select("*").limit(1);
  assert(Boolean(error) && (!data || data.length === 0), `RLS anon blocked: ${table}`);
}

const { error: rpcErr } = await anon.rpc("verify_pass", {
  p_hash: "0".repeat(64),
  p_mode: "CHECKIN",
  p_staff: "00000000-0000-0000-0000-000000000000",
});
assert(Boolean(rpcErr), "RPC anon blocked: verify_pass");

// 3. Verify private buckets
const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const { data: buckets } = await admin.storage.listBuckets();
for (const bName of ["photos", "receipts", "cards", "backups"]) {
  const b = (buckets || []).find((x) => x.name === bName);
  assert(Boolean(b) && b.public === false, `private bucket enforced: ${bName}`);
}

// 4. Verify live HTTP security headers & protected route blocks
const homeRes = await fetch(`${BASE_URL}/`);
assert(
  homeRes.status === 200 &&
    homeRes.headers.get("x-frame-options") === "DENY" &&
    homeRes.headers.get("x-content-type-options") === "nosniff" &&
    Boolean(homeRes.headers.get("content-security-policy")),
  "security headers present on / (CSP, X-Frame-Options: DENY, nosniff)"
);

for (const protectedApi of [
  "/api/admin/export",
  "/api/cron/backup",
  "/api/cron/cleanup-uploads",
]) {
  const r = await fetch(`${BASE_URL}${protectedApi}`);
  assert(r.status === 401, `unauthenticated blocked (401): ${protectedApi}`);
}

console.log("PHASE 8 SECURITY AUDIT PASSED!");
