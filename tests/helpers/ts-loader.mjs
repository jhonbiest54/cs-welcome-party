import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMainThread } from "node:worker_threads";

const SRC_ROOT = fileURLToPath(new URL("../../src/", import.meta.url));
const PROBE_EXTENSIONS = [".ts", ".tsx", ".mts", ".mjs", ".js", ".cjs"];
const INDEX_FILES = ["index.ts", "index.tsx", "index.mts", "index.mjs", "index.js"];

if (isMainThread) {
  register(import.meta.url);
}

function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isDirectory(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function resolveFileCandidate(basePath) {
  if (isFile(basePath)) {
    return basePath;
  }

  for (const ext of PROBE_EXTENSIONS) {
    const withExt = `${basePath}${ext}`;
    if (isFile(withExt)) {
      return withExt;
    }
  }

  if (basePath.endsWith(".js")) {
    const stem = basePath.slice(0, -3);
    for (const ext of [".ts", ".tsx", ".mts"]) {
      const candidate = `${stem}${ext}`;
      if (isFile(candidate)) {
        return candidate;
      }
    }
  }

  if (isDirectory(basePath)) {
    for (const indexFile of INDEX_FILES) {
      const candidate = path.join(basePath, indexFile);
      if (isFile(candidate)) {
        return candidate;
      }
    }
  }

  return null;
}

export async function resolve(specifier, context, nextResolve) {
  const parentUrl = context.parentURL;
  const fromNodeModules =
    typeof parentUrl === "string" &&
    (parentUrl.includes("/node_modules/") || parentUrl.includes("\\node_modules\\"));

  if (!fromNodeModules) {
    const qIdx = specifier.search(/[?#]/);
    const rawPath = qIdx === -1 ? specifier : specifier.slice(0, qIdx);
    const suffix = qIdx === -1 ? "" : specifier.slice(qIdx);

    if (rawPath.startsWith("@/")) {
      const rel = rawPath.slice(2);
      const target = resolveFileCandidate(path.resolve(SRC_ROOT, rel));
      if (target) {
        return {
          url: `${pathToFileURL(target).href}${suffix}`,
          shortCircuit: true,
        };
      }
    }

    if (
      (rawPath.startsWith("./") || rawPath.startsWith("../") || rawPath.startsWith("/")) &&
      typeof parentUrl === "string" &&
      parentUrl.startsWith("file:")
    ) {
      const parentDir = path.dirname(fileURLToPath(parentUrl));
      const candidatePath = rawPath.startsWith("/") ? rawPath : path.resolve(parentDir, rawPath);
      const target = resolveFileCandidate(candidatePath);
      if (target) {
        return {
          url: `${pathToFileURL(target).href}${suffix}`,
          shortCircuit: true,
        };
      }
    }
  }

  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      err.code === "ERR_MODULE_NOT_FOUND" &&
      specifier.startsWith("next/") &&
      !specifier.endsWith(".js")
    ) {
      return nextResolve(`${specifier}.js`, context);
    }
    throw err;
  }
}
