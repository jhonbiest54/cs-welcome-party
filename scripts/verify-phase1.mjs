import fs from "node:fs";
import path from "node:path";

function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const k = trimmed.slice(0, idx).trim();
    const v = trimmed.slice(idx + 1).trim().replace(/^"|"$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnv();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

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

async function verify() {
  let failures = 0;

  // 1. Env presence
  const required = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "PASS_SECRET",
    "CRON_SECRET",
    "UPSTASH_REDIS_REST_URL",
    "UPSTASH_REDIS_REST_TOKEN",
  ];
  for (const k of required) {
    if (!process.env[k]) {
      console.error(`FAIL env: ${k} missing`);
      failures++;
    }
  }
  console.log("OK   env: All core Phase 1 env vars present");

  // 2. Upstash Redis
  const redisRes = await fetch(`${redisUrl}/ping`, {
    headers: { Authorization: `Bearer ${redisToken}` },
  });
  if (redisRes.ok) {
    console.log("OK   redis: Upstash PING ->", await redisRes.text());
  } else {
    console.error("FAIL redis:", redisRes.status);
    failures++;
  }

  // 3. Storage buckets
  const bRes = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  const buckets = await bRes.json();
  const requiredBuckets = ["photos", "receipts", "cards", "backups"];
  for (const name of requiredBuckets) {
    const found = Array.isArray(buckets) ? buckets.find((b) => b.name === name) : null;
    if (!found || found.public !== false) {
      console.error(`FAIL bucket: ${name} missing or public`);
      failures++;
    } else {
      console.log(`OK   bucket: ${name} (public=false)`);
    }
  }

  // 4. Schema applied? (service_role check on event_settings)
  const svcTableRes = await fetch(`${supabaseUrl}/rest/v1/event_settings?select=id&limit=1`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
  if (!svcTableRes.ok) {
    const errText = await svcTableRes.text();
    console.warn(`WARN schema: Migration 001_init.sql not applied yet (${svcTableRes.status}: ${errText})`);
    console.warn("     -> Run supabase/migrations/001_init.sql in Supabase SQL Editor, then re-run npm run verify:phase1");
    failures++;
  } else {
    console.log("OK   schema: event_settings reachable by service_role");

    const onboardingCheck = await fetch(
      `${supabaseUrl}/rest/v1/staff_profiles?select=onboarding_status,phone,photo_path&limit=1`,
      { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` } }
    );
    if (!onboardingCheck.ok) {
      console.warn("WARN schema: Migration 002_cr_onboarding.sql not applied yet -> Run supabase/migrations/002_cr_onboarding.sql in Supabase SQL Editor");
      failures++;
    } else {
      console.log("OK   schema: 002_cr_onboarding columns present on staff_profiles");
    }

    // 5. Anon blocked from reading every table
    for (const t of tables) {
      const r = await fetch(`${supabaseUrl}/rest/v1/${t}?select=*&limit=1`, {
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      });
      if (r.status === 401 || r.status === 403 || r.status === 404) {
        console.log(`OK   rls: anon blocked on ${t} (HTTP ${r.status})`);
      } else {
        const body = await r.text();
        console.error(`FAIL rls: anon received HTTP ${r.status} on ${t}: ${body}`);
        failures++;
      }
    }

    // 6. Anon blocked from calling verify_pass RPC
    const rpcRes = await fetch(`${supabaseUrl}/rest/v1/rpc/verify_pass`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_hash: "0".repeat(64),
        p_mode: "INSPECT",
        p_staff: "00000000-0000-0000-0000-000000000000",
      }),
    });
    if (rpcRes.status === 401 || rpcRes.status === 403 || rpcRes.status === 404) {
      console.log(`OK   rpc: anon blocked from verify_pass (HTTP ${rpcRes.status})`);
    } else {
      console.error(`FAIL rpc: anon could invoke verify_pass (HTTP ${rpcRes.status})`);
      failures++;
    }
  }

  // 7. Auth providers check
  const authRes = await fetch(`${supabaseUrl}/auth/v1/settings`, {
    headers: { apikey: anonKey },
  });
  const authJson = await authRes.json().catch(() => ({}));
  console.log(
    `INFO auth: email=${Boolean(authJson.external?.email)}, google=${Boolean(authJson.external?.google)}`
  );

  process.exit(failures > 0 ? 1 : 0);
}

verify();
