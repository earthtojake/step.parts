import { getCloudflareContext } from "@opennextjs/cloudflare";
import { stepUrlForId } from "@/lib/part-download";
import { previewAssetUrl } from "@/lib/preview-assets";
import type { Part } from "@/types/part";

// Generated from catalog/parts.sqlite by scripts/runtime-catalog.mjs.
export const RUNTIME_CATALOG_ASSET_PATH = "/_catalog/parts.json";

export type CatalogDbRow = {
  id: string;
  source_order: number;
  name: string;
  description: string;
  category: string;
  family: string | null;
  tags_json: string;
  aliases_json: string;
  standard_body: string | null;
  standard_number: string | null;
  standard_designation: string | null;
  step_source: string | null;
  product_page: string | null;
  attributes_json: string;
  search_text: string;
  step_byte_size: number;
  step_sha256: string;
};

export type CatalogFileInfo = {
  sha256: string;
  lastModified: Date;
};

type RuntimeCatalogFile = {
  sha256: string;
  lastModified: string;
  columns: (keyof CatalogDbRow)[];
  rows: unknown[][];
};

export type Catalog = {
  fileInfo: CatalogFileInfo;
  // Rows in source_order, the catalog's canonical order.
  rows: CatalogDbRow[];
  rowsById: Map<string, CatalogDbRow>;
  tagsById: Map<string, string[]>;
  parts?: Part[];
  memo: Map<string, unknown>;
};

type CatalogCache = {
  catalog?: Catalog;
  loading?: Promise<Catalog>;
  localMtimeMs?: number;
};

const globalCatalog = globalThis as typeof globalThis & {
  __stepPartsCatalog?: CatalogCache;
};

function catalogCache() {
  globalCatalog.__stepPartsCatalog ??= {};
  return globalCatalog.__stepPartsCatalog;
}

function parseRuntimeCatalog(text: string): Catalog {
  const file = JSON.parse(text) as RuntimeCatalogFile;
  const rows = file.rows.map((values) => {
    const row: Record<string, unknown> = {};
    file.columns.forEach((column, index) => {
      row[column] = values[index];
    });
    return row as CatalogDbRow;
  });

  return {
    fileInfo: {
      sha256: file.sha256,
      lastModified: new Date(file.lastModified),
    },
    rows,
    rowsById: new Map(rows.map((row) => [row.id, row])),
    tagsById: new Map(rows.map((row) => [row.id, JSON.parse(row.tags_json) as string[]])),
    memo: new Map(),
  };
}

function cloudflareAssets() {
  if (process.env.NODE_ENV === "development") {
    return null;
  }

  try {
    return getCloudflareContext().env.ASSETS ?? null;
  } catch {
    // Not running on Workers: next build prerendering or a local Node server.
    return null;
  }
}

async function readLocalRuntimeCatalog(cache: CatalogCache) {
  const [{ readFile, stat }, path] = await Promise.all([import("node:fs/promises"), import("node:path")]);
  const filePath = path.join(process.cwd(), "public", RUNTIME_CATALOG_ASSET_PATH);

  let stats;
  try {
    stats = await stat(filePath);
  } catch {
    throw new Error(
      `Missing runtime catalog at public${RUNTIME_CATALOG_ASSET_PATH}. Run node scripts/runtime-catalog.mjs (npm run dev and npm run build do this).`,
    );
  }

  if (cache.catalog && cache.localMtimeMs === stats.mtimeMs) {
    return cache.catalog;
  }

  const catalog = parseRuntimeCatalog(await readFile(filePath, "utf8"));
  cache.localMtimeMs = stats.mtimeMs;
  return catalog;
}

async function loadCatalog(cache: CatalogCache) {
  const assets = cloudflareAssets();

  if (!assets) {
    return readLocalRuntimeCatalog(cache);
  }

  const response = await assets.fetch(new Request(`https://assets.local${RUNTIME_CATALOG_ASSET_PATH}`));
  if (!response.ok) {
    throw new Error(`Unable to load runtime catalog asset: ${response.status} ${response.statusText}`);
  }

  return parseRuntimeCatalog(await response.text());
}

export async function getCatalog(): Promise<Catalog> {
  const cache = catalogCache();

  // Local Node servers pick up a regenerated catalog; Workers load it once per isolate.
  if (cache.catalog && (cache.localMtimeMs === undefined || process.env.NODE_ENV !== "development")) {
    return cache.catalog;
  }

  cache.loading ??= loadCatalog(cache)
    .then((catalog) => {
      cache.catalog = catalog;
      return catalog;
    })
    .finally(() => {
      cache.loading = undefined;
    });

  return cache.loading;
}

export function glbUrlForRow(row: Pick<CatalogDbRow, "id" | "step_sha256">) {
  return previewAssetUrl("glb", row.id, row.step_sha256);
}

export function pngUrlForRow(row: Pick<CatalogDbRow, "id" | "step_sha256">) {
  return previewAssetUrl("png", row.id, row.step_sha256);
}

function parseJson<T>(value: string): T {
  return JSON.parse(value) as T;
}

export function partFromCatalogRow(row: CatalogDbRow): Part {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    ...(row.family ? { family: row.family } : {}),
    tags: parseJson<string[]>(row.tags_json),
    aliases: parseJson<string[]>(row.aliases_json),
    ...(row.standard_designation
      ? {
          standard: {
            body: row.standard_body ?? "",
            number: row.standard_number ?? "",
            designation: row.standard_designation,
          },
        }
      : {}),
    ...(row.step_source ? { stepSource: row.step_source } : {}),
    ...(row.product_page ? { productPage: row.product_page } : {}),
    attributes: parseJson<Part["attributes"]>(row.attributes_json),
    stepUrl: stepUrlForId(row.id),
    glbUrl: glbUrlForRow(row),
    pngUrl: pngUrlForRow(row),
    byteSize: row.step_byte_size,
    sha256: row.step_sha256,
  };
}

export async function getCatalogFileInfo() {
  return (await getCatalog()).fileInfo;
}

export async function readAllCatalogParts() {
  const catalog = await getCatalog();
  catalog.parts ??= catalog.rows.map(partFromCatalogRow);
  return catalog.parts;
}

export async function readCatalogPart(id: string) {
  const row = (await getCatalog()).rowsById.get(id);
  return row ? partFromCatalogRow(row) : null;
}
