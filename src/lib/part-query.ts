import { serializePartsForAgent } from "@/lib/agent-parts";
import { getCatalog, partFromCatalogRow, type Catalog, type CatalogDbRow } from "@/lib/catalog-db";
import { getCatalogMetadata } from "@/lib/catalog-metadata";
import {
  DEFAULT_PART_PAGE,
  DEFAULT_PART_PAGE_SIZE,
  MAX_PART_PAGE_SIZE,
} from "@/lib/part-query-constants";
import { SHOWCASE_PART_IDS } from "@/lib/part-showcase";
import type { PartFacet, PartQueryFilters, PartQueryResult } from "@/types/part-query";

export {
  DEFAULT_PART_PAGE,
  DEFAULT_PART_PAGE_SIZE,
  MAX_PART_PAGE_SIZE,
} from "@/lib/part-query-constants";

type SearchParamsRecord = Record<string, string | string[] | undefined>;
type PartQueryInput = URLSearchParams | SearchParamsRecord;

function valuesFor(input: PartQueryInput, key: string) {
  if (input instanceof URLSearchParams) {
    return input.getAll(key).flatMap(splitParamValue);
  }

  return splitParamValue(input[key]);
}

function splitParamValue(value: string | string[] | undefined) {
  const values = Array.isArray(value) ? value : value ? [value] : [];

  return values
    .flatMap((entry) => entry.split(","))
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function parsePositiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function firstValue(input: PartQueryInput, key: string) {
  return valuesFor(input, key)[0];
}

function normalize(value: string | undefined) {
  return value?.trim().toLowerCase() ?? "";
}

function uniqueValues(values: string[]) {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const value of values) {
    const normalized = normalize(value);
    if (!normalized || seen.has(normalized)) {
      continue;
    }

    seen.add(normalized);
    unique.push(value);
  }

  return unique;
}

function parseFilters(input: PartQueryInput): PartQueryFilters {
  return {
    q: firstValue(input, "q") ?? "",
    tags: uniqueValues(valuesFor(input, "tag")),
    categories: uniqueValues(valuesFor(input, "category")),
    families: uniqueValues(valuesFor(input, "family")),
    standards: uniqueValues(valuesFor(input, "standard")),
  };
}

function parsePage(input: PartQueryInput) {
  return parsePositiveInteger(firstValue(input, "page"), DEFAULT_PART_PAGE);
}

function parsePageSize(input: PartQueryInput) {
  return Math.min(
    parsePositiveInteger(firstValue(input, "pageSize"), DEFAULT_PART_PAGE_SIZE),
    MAX_PART_PAGE_SIZE,
  );
}

type RowFilter = (row: CatalogDbRow) => boolean;

function normalizedValues(values: string[]) {
  return values.map(normalize).filter(Boolean);
}

// SQLite's built-in lower() folds ASCII letters only.
function sqliteLower(value: string) {
  return value.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

function buildWhere(catalog: Catalog, filters: PartQueryFilters): RowFilter | null {
  const predicates: RowFilter[] = [];
  const tokens = filters.q.toLowerCase().trim().split(/\s+/).filter(Boolean);

  for (const token of tokens) {
    predicates.push((row) => row.search_text.includes(token));
  }

  const categories = new Set(normalizedValues(filters.categories));
  if (categories.size > 0) {
    predicates.push((row) => categories.has(row.category));
  }

  const families = new Set(normalizedValues(filters.families));
  if (families.size > 0) {
    predicates.push((row) => row.family !== null && families.has(row.family));
  }

  const standards = normalizedValues(filters.standards);
  if (standards.length > 0) {
    predicates.push((row) => {
      const body = row.standard_body ?? "";
      const number = row.standard_number ?? "";
      const forms = [
        sqliteLower(row.standard_designation ?? ""),
        sqliteLower(body + number),
        sqliteLower(`${body} ${number}`),
      ];
      return standards.some((standard) => forms.includes(standard));
    });
  }

  const tags = new Set(normalizedValues(filters.tags));
  if (tags.size > 0) {
    predicates.push((row) => tagsForRow(catalog, row).some((tag) => tags.has(sqliteLower(tag))));
  }

  if (predicates.length === 0) {
    return null;
  }

  return (row) => predicates.every((predicate) => predicate(row));
}

function buildCategoryOnlyWhere(filters: PartQueryFilters): RowFilter | null {
  const categories = new Set(normalizedValues(filters.categories));
  return categories.size > 0 ? (row) => categories.has(row.category) : null;
}

function tagsForRow(catalog: Catalog, row: CatalogDbRow) {
  return catalog.tagsById.get(row.id) ?? [];
}

function filterRows(catalog: Catalog, where: RowFilter | null) {
  return where ? catalog.rows.filter(where) : catalog.rows;
}

function sortFacets(a: PartFacet, b: PartFacet) {
  return b.count - a.count || a.value.localeCompare(b.value);
}

function binaryCompare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// Equivalent of SELECT value, COUNT(*) ... GROUP BY value: groups come out in
// binary order, then the stable facet sort orders them for display.
function facetsFromCounts(counts: Map<string, number>) {
  return Array.from(counts.entries())
    .sort(([a], [b]) => binaryCompare(a, b))
    .map(([value, count]): PartFacet => ({ value, count }))
    .sort(sortFacets);
}

function countScalarFacet(rows: CatalogDbRow[], column: "category" | "family" | "standard_designation") {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const value = row[column];
    if (value !== null) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  return facetsFromCounts(counts);
}

function countTagFacet(catalog: Catalog, rows: CatalogDbRow[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const tag of tagsForRow(catalog, row)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return facetsFromCounts(counts);
}

type FacetSet = PartQueryResult["facets"];

function buildFacets(catalog: Catalog, rows: CatalogDbRow[]): FacetSet {
  return {
    tags: countTagFacet(catalog, rows),
    categories: countScalarFacet(rows, "category"),
    families: countScalarFacet(rows, "family"),
    standards: countScalarFacet(rows, "standard_designation"),
  };
}

function cloneFacets(facets: FacetSet): FacetSet {
  return {
    tags: facets.tags.map((facet) => ({ ...facet })),
    categories: facets.categories.map((facet) => ({ ...facet })),
    families: facets.families.map((facet) => ({ ...facet })),
    standards: facets.standards.map((facet) => ({ ...facet })),
  };
}

function globalFacets(catalog: Catalog) {
  let facets = catalog.memo.get("globalFacets") as FacetSet | undefined;
  if (!facets) {
    facets = buildFacets(catalog, catalog.rows);
    catalog.memo.set("globalFacets", facets);
  }
  return cloneFacets(facets);
}

function buildFilterFacets(catalog: Catalog, filters: PartQueryFilters) {
  const global = globalFacets(catalog);

  if (filters.categories.length === 0) {
    return global;
  }

  const categoryFacets = buildFacets(catalog, filterRows(catalog, buildCategoryOnlyWhere(filters)));

  return {
    ...categoryFacets,
    categories: global.categories,
  };
}

function hasActiveFilters(filters: PartQueryFilters) {
  return (
    normalize(filters.q) !== "" ||
    filters.tags.length > 0 ||
    filters.categories.length > 0 ||
    filters.families.length > 0 ||
    filters.standards.length > 0
  );
}

function selectRowsByIds(catalog: Catalog, ids: string[]) {
  const idOrder = new Map(ids.map((id, index) => [id, index]));
  const rows = Array.from(new Set(ids))
    .map((id) => catalog.rowsById.get(id))
    .filter((row): row is CatalogDbRow => Boolean(row));

  return rows.sort((a, b) => (idOrder.get(a.id) ?? 0) - (idOrder.get(b.id) ?? 0));
}

function selectRowsBySourceOrderExcludingIds(
  catalog: Catalog,
  excludedIds: readonly string[],
  limit: number,
  offset: number,
) {
  const excluded = new Set(excludedIds);
  const rows = excluded.size > 0 ? catalog.rows.filter((row) => !excluded.has(row.id)) : catalog.rows;
  return rows.slice(offset, offset + limit);
}

function selectRowsByShowcaseOrder(catalog: Catalog, limit: number, offset: number) {
  const showcasePageIds =
    offset < SHOWCASE_PART_IDS.length
      ? SHOWCASE_PART_IDS.slice(offset, offset + limit)
      : [];
  const showcaseRows = selectRowsByIds(catalog, [...showcasePageIds]);
  const remaining = limit - showcaseRows.length;

  if (remaining <= 0) {
    return showcaseRows;
  }

  const sourceOffset = Math.max(0, offset - SHOWCASE_PART_IDS.length);
  return [
    ...showcaseRows,
    ...selectRowsBySourceOrderExcludingIds(catalog, SHOWCASE_PART_IDS, remaining, sourceOffset),
  ];
}

function maybeLogQueryTiming(startedAt: number, total: number, rows: number) {
  if (process.env.NODE_ENV !== "development" || process.env.STEP_PARTS_QUERY_TIMING !== "1") {
    return;
  }

  const elapsedMs = Math.round((performance.now() - startedAt) * 10) / 10;
  console.info(`[step.parts] queryParts total=${total} rows=${rows} elapsedMs=${elapsedMs}`);
}

export async function queryParts(input: PartQueryInput): Promise<PartQueryResult> {
  const startedAt = performance.now();
  const filters = parseFilters(input);
  const pageSize = parsePageSize(input);
  const requestedPage = parsePage(input);
  const catalog = await getCatalog();
  const catalogInfo = await getCatalogMetadata();
  const matchingRows = filterRows(catalog, buildWhere(catalog, filters));
  const total = matchingRows.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const page = totalPages === 0 ? DEFAULT_PART_PAGE : Math.min(requestedPage, totalPages);
  const start = (page - 1) * pageSize;
  const rows = hasActiveFilters(filters)
    ? matchingRows.slice(start, start + pageSize)
    : selectRowsByShowcaseOrder(catalog, pageSize, start);
  const pagedParts = rows.map(partFromCatalogRow);
  const facets = buildFilterFacets(catalog, filters);
  maybeLogQueryTiming(startedAt, total, rows.length);

  return {
    catalog: catalogInfo,
    items: serializePartsForAgent(pagedParts),
    page,
    pageSize,
    total,
    totalPages,
    hasNextPage: totalPages > 0 && page < totalPages,
    hasPreviousPage: page > 1,
    facets,
    filters,
  };
}
