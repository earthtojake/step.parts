// Writes the app's runtime catalog: a compact JSON copy of catalog/parts.sqlite
// that the Worker loads from its static assets. Run by `npm run dev`,
// `npm run build`, and `node scripts/generate-catalog.mjs`.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readCatalogRows, sqliteCatalogPath } from "./catalog-utils.mjs";

export const RUNTIME_CATALOG_ASSET_PATH = "/_catalog/parts.json";
export const runtimeCatalogPath = path.join(process.cwd(), "public", RUNTIME_CATALOG_ASSET_PATH);

// Workers static assets cap single files at 25 MiB.
const MAX_RUNTIME_CATALOG_BYTES = 24 * 1024 * 1024;

const RUNTIME_COLUMNS = [
  "id",
  "source_order",
  "name",
  "description",
  "category",
  "family",
  "tags_json",
  "aliases_json",
  "standard_body",
  "standard_number",
  "standard_designation",
  "step_source",
  "product_page",
  "attributes_json",
  "search_text",
  "step_byte_size",
  "step_sha256",
];

function git(args, timeout = 60_000) {
  return execFileSync("git", args, {
    cwd: process.cwd(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout,
  }).trim();
}

function gitDate(args) {
  try {
    const value = git(["log", "-1", "--format=%cI", ...args]);
    return value ? new Date(value) : null;
  } catch {
    return null;
  }
}

// CI builds clone shallowly, where every file appears to change in the newest
// commit. Fetch the rest of the commit history (no file contents) first.
function ensureCommitHistory() {
  if (!process.env.CI && !process.env.WORKERS_CI) {
    return;
  }

  try {
    if (git(["rev-parse", "--is-shallow-repository"]) === "true") {
      git(["fetch", "--quiet", "--unshallow", "--filter=blob:none", "origin"]);
    }
  } catch {
    // Fall back to the checked-out commit's date below.
  }
}

// The catalog's last change: the newest commit touching parts.sqlite, else the
// checked-out commit, else the file's own mtime.
function catalogLastModified(filePath) {
  ensureCommitHistory();
  const relativePath = path.relative(process.cwd(), filePath);
  const date = gitDate(["--", relativePath]) ?? gitDate([]) ?? statSync(filePath).mtime;
  return new Date(Math.floor(date.getTime() / 1000) * 1000).toISOString();
}

export function writeRuntimeCatalog({ filePath = sqliteCatalogPath, outputPath = runtimeCatalogPath } = {}) {
  const catalogBytes = readFileSync(filePath);
  const rows = readCatalogRows({ filePath });
  const body = JSON.stringify({
    sha256: createHash("sha256").update(catalogBytes).digest("hex"),
    lastModified: catalogLastModified(filePath),
    columns: RUNTIME_COLUMNS,
    rows: rows.map((row) => RUNTIME_COLUMNS.map((column) => row[column] ?? null)),
  });

  if (Buffer.byteLength(body) > MAX_RUNTIME_CATALOG_BYTES) {
    throw new Error(
      `Runtime catalog is ${Buffer.byteLength(body)} bytes, over the ${MAX_RUNTIME_CATALOG_BYTES}-byte static asset budget; split it before deploying.`,
    );
  }

  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, body);
  return { rows: rows.length, bytes: Buffer.byteLength(body) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { rows, bytes } = writeRuntimeCatalog();
  console.log(`Wrote runtime catalog for ${rows} parts (${(bytes / 1024 / 1024).toFixed(1)} MB) to public${RUNTIME_CATALOG_ASSET_PATH}.`);
}
