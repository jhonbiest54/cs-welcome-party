import fs from "node:fs";
import path from "node:path";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[k]) process.env[k] = v;
  }
}

function walkFiles(dir, extensions) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, extensions));
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Strips single-line and multi-line JS/TS comments while preserving strings and template literals.
 */
function stripComments(source) {
  let out = "";
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const cur = source[i];
        out += cur;
        if (cur === "\\" && i + 1 < len) {
          i++;
          out += source[i];
          i++;
          continue;
        }
        i++;
        if (cur === quote) break;
      }
      continue;
    }

    if (ch === "/" && next === "/") {
      i += 2;
      while (i < len && source[i] !== "\n") i++;
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

function parseArgs(argv) {
  let baseUrl = process.env.AI_VERIFY_BASE_URL || "";
  let requireBuild = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--base-url" && argv[i + 1]) {
      baseUrl = argv[i + 1];
      i++;
    } else if (arg.startsWith("--base-url=")) {
      baseUrl = arg.slice("--base-url=".length);
    } else if (arg === "--require-build") {
      requireBuild = true;
    }
  }

  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    requireBuild,
  };
}

function parseKeyPool(raw) {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);
}

function findInMemoryCollections(code) {
  const safeReceivers = new Set();
  const declRegex =
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+(?:Map|Set|Headers|URLSearchParams)\b/g;
  let match;
  while ((match = declRegex.exec(code)) !== null) {
    safeReceivers.add(match[1]);
  }
  return safeReceivers;
}

function checkZeroDbMutations(rootDir) {
  let failures = 0;
  const targets = [
    { label: "src/lib/ai", dir: path.join(rootDir, "src", "lib", "ai"), required: true },
    { label: "src/app/api/ai", dir: path.join(rootDir, "src", "app", "api", "ai"), required: false },
  ];

  let totalScanned = 0;

  for (const target of targets) {
    if (!fs.existsSync(target.dir)) {
      if (target.required) {
        console.error(`FAIL db-readonly: required directory missing (${target.label})`);
        failures++;
      } else {
        console.log(`INFO db-readonly: ${target.label} not created yet — skipped`);
      }
      continue;
    }

    const files = walkFiles(target.dir, [".ts", ".tsx", ".mts", ".js", ".mjs"]);
    for (const file of files) {
      totalScanned++;
      const rel = path.relative(rootDir, file);
      const raw = fs.readFileSync(file, "utf8");
      const code = stripComments(raw);
      const safeCollections = findInMemoryCollections(code);

      const directMutationRegex = /\.\s*(insert|update|upsert|rpc)\s*\(/g;
      let m;
      while ((m = directMutationRegex.exec(code)) !== null) {
        console.error(`FAIL db-readonly: forbidden .${m[1]}( call in ${rel}`);
        failures++;
      }

      const deleteRegex = /([A-Za-z_$][\w$]*)?\s*\.\s*delete\s*\(([^)]*)\)/g;
      while ((m = deleteRegex.exec(code)) !== null) {
        const receiver = m[1] || "";
        const args = (m[2] || "").trim();
        const isSafeCollectionCall = receiver && safeCollections.has(receiver) && args.length > 0;
        if (!isSafeCollectionCall) {
          console.error(`FAIL db-readonly: forbidden .delete( call in ${rel}`);
          failures++;
        }
      }
    }
  }

  if (failures === 0) {
    console.log(`OK   db-readonly: scanned ${totalScanned} AI server files — zero DB write/mutation calls`);
  }
  return failures;
}

function checkClientBoundaries(rootDir) {
  let failures = 0;

  const componentFiles = walkFiles(path.join(rootDir, "src", "components"), [
    ".ts",
    ".tsx",
    ".mts",
    ".js",
    ".mjs",
  ]);
  const appPageFiles = walkFiles(path.join(rootDir, "src", "app"), [".tsx", ".ts"]).filter((f) =>
    /[/\\]page\.(?:tsx|ts)$/.test(f)
  );
  const allSrcFiles = walkFiles(path.join(rootDir, "src"), [".ts", ".tsx", ".mts", ".js", ".mjs"]);
  const clientDirectiveFiles = allSrcFiles.filter((f) => {
    const head = fs.readFileSync(f, "utf8").slice(0, 256);
    return /^\s*["']use client["']\s*;?/.test(head);
  });

  const filesToScan = Array.from(
    new Set([...componentFiles, ...appPageFiles, ...clientDirectiveFiles])
  );

  const forbiddenTokens = [
    "GEMINI_API_KEYS",
    "OPENROUTER_API_KEY",
    "GROQ_API_KEY",
    "@/lib/ai/router",
    "@/lib/ai/context",
    "@/lib/ai/prompts",
    "@/lib/ai/rate-limit",
  ];

  for (const file of filesToScan) {
    const rel = path.relative(rootDir, file);
    const content = fs.readFileSync(file, "utf8");
    for (const token of forbiddenTokens) {
      if (content.includes(token)) {
        console.error(`FAIL client-boundary: forbidden reference "${token}" in ${rel}`);
        failures++;
      }
    }
  }

  // Also ensure zero NEXT_PUBLIC_* AI provider key env vars anywhere in src/
  for (const file of allSrcFiles) {
    const rel = path.relative(rootDir, file);
    const content = fs.readFileSync(file, "utf8");
    if (/NEXT_PUBLIC_(?:GEMINI|OPENROUTER|GROQ)/.test(content)) {
      console.error(`FAIL client-boundary: NEXT_PUBLIC AI key variable detected in ${rel}`);
      failures++;
    }
  }

  if (failures === 0) {
    console.log(
      `OK   client-boundary: scanned ${filesToScan.length} client/page files — zero AI secrets or server-only AI imports`
    );
  }
  return failures;
}

function checkBuiltStaticBundles(rootDir, requireBuild) {
  let failures = 0;
  const distDir = process.env.NEXT_DIST_DIR || ".next";
  const staticDir = path.resolve(rootDir, distDir, "static");

  if (!fs.existsSync(staticDir)) {
    const msg = `bundle: ${path.relative(rootDir, staticDir)} not present — skipping built JS bundle scan`;
    if (requireBuild) {
      console.error(`FAIL ${msg}`);
      return 1;
    }
    console.log(`INFO ${msg}`);
    return 0;
  }

  const jsFiles = walkFiles(staticDir, [".js", ".mjs"]);
  const envTokens = ["GEMINI_API_KEYS", "OPENROUTER_API_KEY", "GROQ_API_KEY"];
  const keyPrefixes = ["AIzaSy", "sk-or-v1-", "gsk_"];
  const configuredSecrets = [
    ...parseKeyPool(process.env.GEMINI_API_KEYS),
    ...parseKeyPool(process.env.OPENROUTER_API_KEY),
    ...parseKeyPool(process.env.GROQ_API_KEY),
  ];

  const forbidden = [
    ...envTokens.map((v) => ({ label: `env-name:${v}`, value: v })),
    ...keyPrefixes.map((v) => ({ label: `key-prefix:${v}`, value: v })),
    ...configuredSecrets.map((v, idx) => ({ label: `configured-secret#${idx + 1}`, value: v })),
  ];

  for (const file of jsFiles) {
    const rel = path.relative(rootDir, file);
    const content = fs.readFileSync(file, "utf8");
    for (const item of forbidden) {
      if (content.includes(item.value)) {
        console.error(`FAIL bundle: leaked ${item.label} in ${rel}`);
        failures++;
      }
    }
  }

  if (failures === 0) {
    console.log(`OK   bundle: scanned ${jsFiles.length} built JS files in ${distDir}/static — zero leaks`);
  }
  return failures;
}

async function checkLiveEndpoints(baseUrl) {
  if (!baseUrl) {
    console.log("INFO live-auth: no --base-url or AI_VERIFY_BASE_URL provided — skipped");
    return 0;
  }

  let failures = 0;
  const checks = [
    { path: "/api/ai/chat", body: { message: "hello" } },
    { path: "/api/ai/receipt-scan", body: { mode: "cr_precheck" } },
    {
      path: "/api/ai/draft",
      body: { target: "announcement", language: "en", notes: "test notice" },
    },
  ];

  for (const check of checks) {
    try {
      const res = await fetch(`${baseUrl}${check.path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(check.body),
      });
      if (res.status !== 401) {
        console.error(`FAIL live-auth: POST ${check.path} returned HTTP ${res.status} (expected 401)`);
        failures++;
      } else {
        console.log(`OK   live-auth: POST ${check.path} rejected unauthenticated request (HTTP 401)`);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error(`FAIL live-auth: POST ${check.path} request failed (${reason})`);
      failures++;
    }
  }

  return failures;
}

async function main() {
  loadEnvLocal();
  const rootDir = process.cwd();
  const { baseUrl, requireBuild } = parseArgs(process.argv.slice(2));

  let failures = 0;
  failures += checkZeroDbMutations(rootDir);
  failures += checkClientBoundaries(rootDir);
  failures += checkBuiltStaticBundles(rootDir, requireBuild);
  failures += await checkLiveEndpoints(baseUrl);

  if (failures > 0) {
    console.error(`\nAI SECURITY VERIFICATION FAILED (${failures} issue(s))`);
    process.exit(1);
  }

  console.log("\nAI SECURITY VERIFICATION PASSED");
}

main();
