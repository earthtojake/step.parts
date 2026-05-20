import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_DIRECTORY_PART_PAGE_SIZE } from "../src/lib/part-query-constants.ts";
import { SHOWCASE_PART_IDS } from "../src/lib/part-showcase.ts";

function placeholders(values) {
  return values.map(() => "?").join(", ");
}

function selectRowsByIds(db, ids) {
  const idOrder = new Map(ids.map((id, index) => [id, index]));
  const rows = db
    .prepare(`SELECT id, category, family FROM parts WHERE id IN (${placeholders(ids)})`)
    .all(...ids);

  return rows.sort((a, b) => idOrder.get(a.id) - idOrder.get(b.id));
}

assert.equal(
  SHOWCASE_PART_IDS.length % 10,
  0,
  "Showcase length must fill complete rows at both 2-column and 5-column grid widths.",
);
assert.ok(
  SHOWCASE_PART_IDS.length >= DEFAULT_DIRECTORY_PART_PAGE_SIZE,
  `Showcase should cover at least one default ${DEFAULT_DIRECTORY_PART_PAGE_SIZE}-item directory page.`,
);
assert.equal(
  new Set(SHOWCASE_PART_IDS).size,
  SHOWCASE_PART_IDS.length,
  "Showcase IDs must be unique.",
);

const db = new DatabaseSync("catalog/parts.sqlite", { readOnly: true });
try {
  const rows = selectRowsByIds(db, [...SHOWCASE_PART_IDS]);
  const ids = rows.map((row) => row.id);
  const categories = new Set(rows.map((row) => row.category));
  const families = new Set(rows.map((row) => row.family).filter(Boolean));

  assert.deepEqual(
    ids,
    [...SHOWCASE_PART_IDS],
    "Every showcase ID must exist in catalog/parts.sqlite.",
  );
  assert.ok(
    categories.size >= 12,
    `Expected showcase variety across at least 12 categories; got ${categories.size}.`,
  );
  assert.ok(
    families.size >= 45,
    `Expected showcase variety across at least 45 families; got ${families.size}.`,
  );

  console.log(
    `Part showcase checks passed: ${rows.length} parts, ${categories.size} categories, ${families.size} families.`,
  );
} finally {
  db.close();
}
