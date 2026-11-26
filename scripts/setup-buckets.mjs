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

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}

const buckets = [
  {
    id: "photos",
    name: "photos",
    public: false,
    file_size_limit: 3 * 1024 * 1024,
    allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
  },
  {
    id: "receipts",
    name: "receipts",
    public: false,
    file_size_limit: 5 * 1024 * 1024,
    allowed_mime_types: ["image/jpeg", "image/png", "image/webp"],
  },
  {
    id: "cards",
    name: "cards",
    public: false,
    file_size_limit: 5 * 1024 * 1024,
    allowed_mime_types: ["image/png"],
  },
  {
    id: "backups",
    name: "backups",
    public: false,
    file_size_limit: 25 * 1024 * 1024,
    allowed_mime_types: [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ],
  },
];

async function run() {
  const res = await fetch(`${url}/storage/v1/bucket`, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
    },
  });
  const existing = await res.json();
  if (!res.ok) {
    console.error("Failed to list buckets:", res.status, existing);
    process.exit(1);
  }
  const existingNames = new Set((existing || []).map((b) => b.name));

  for (const bucket of buckets) {
    if (existingNames.has(bucket.name)) {
      const upd = await fetch(`${url}/storage/v1/bucket/${bucket.id}`, {
        method: "PUT",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          public: false,
          file_size_limit: bucket.file_size_limit,
          allowed_mime_types: bucket.allowed_mime_types,
        }),
      });
      console.log(`Updated bucket '${bucket.name}' (private):`, upd.status);
    } else {
      const crt = await fetch(`${url}/storage/v1/bucket`, {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(bucket),
      });
      const body = await crt.json().catch(() => ({}));
      if (!crt.ok) {
        console.error(`Failed creating bucket '${bucket.name}':`, crt.status, body);
        process.exit(1);
      }
      console.log(`Created private bucket '${bucket.name}':`, crt.status);
    }
  }
}

run();
