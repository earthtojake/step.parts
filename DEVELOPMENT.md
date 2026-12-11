# Development

This guide covers local setup, catalog generation, preview assets, validation, and deployment details for `step.parts`.

## Local Development

Use Node.js 22.5 or newer. The repo includes `.nvmrc`, so `nvm use` will select the same major version used by CI.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Adding Parts

For scripted additions, pass catalog metadata as flags:

```bash
npm run catalog:add -- \
  --step /path/to/iso4762_m3x12.step \
  --name "ISO 4762 socket head cap screw, M3 x 12" \
  --category fastener \
  --family socket-head-cap-screw \
  --tag screw \
  --tag socket-head \
  --tag metric \
  --alias "SHCS M3x12" \
  --standard "ISO 4762" \
  --attr thread=M3 \
  --attr lengthMm=12 \
  --attr driveStyle=hex-socket
```

Use `--dry-run` before writing files when metadata is uncertain.

## Catalog And Assets

The human-authored catalog is `catalog/parts.json`. It contains only semantic fields:

- `id`: stable snake_case ASCII identifier
- `name` and `description`: searchable human-readable text
- `category`: kebab-case broad group such as `fastener`, `actuator`, or `electronics`
- `family`: optional but strongly encouraged kebab-case product/part family used for faceting and related grouping when a natural grouping exists. Examples: `socket-head-cap-screw`, `deep-groove-ball-bearing`, `t-slot-extrusion`, `damiao`, `feetech`, `raspberry-pi`, or `arduino`.
- `tags`: supplemental lowercase kebab-case discovery labels for reusable type, function, material, interface, or feature concepts. Do not duplicate category, family, standard, aliases, model/SKU values, dimensions, manufacturer names, or provenance.
- `aliases`: alternate lookup terms, abbreviations, and compact names
- `standard`: optional `{ body, number, designation }`
- `stepSource`: optional direct live STEP/STP file URL for branded products
- `productPage`: optional sales, product, documentation, or support page for a branded product
- `attributes`: part-specific scalar facts such as `thread`, `lengthMm`, `material`, or `slotSizeMm`

Reserve `stepSource` and `productPage` for branded products with official source or product pages.

See [`TAGGING.md`](TAGGING.md) before adding or reviewing tags. Catalog files live together under `catalog/`:

- `catalog/parts.json`: human-authored source catalog
- `catalog/parts.sqlite`: generated catalog metadata consumed by the app
- `catalog/taxonomy.json`: guardrails for rigid, repeatable families such as standardized fasteners, washers, bearings, stock, and helper geometry
- `catalog/step/{id}.step`
- local generated previews under `public/glb/` and `public/png/` are ignored by Git and published to `https://files.step.parts`

`catalog/taxonomy.json` is intentionally narrow. Use it when a family has predictable identity fields and required attributes, such as `thread` plus `lengthMm` for screws or profile dimensions for stock. Do not add flexible brand, product, or one-off families just to make the taxonomy exhaustive; use existing examples in `catalog/parts.json` and the SQLite search API for those.

Generated catalog rows add stable asset URLs, STEP byte size, and STEP SHA-256 checksum. Refresh SQLite without rebuilding preview assets:

```bash
node scripts/generate-catalog.mjs
```

When local preview assets need to be inspected or repaired, run the catalog asset build. Each selected STEP part is processed as a GLB/PNG pair, and SQLite is not modified.

Use `STEP_PARTS_EXPORT_CONCURRENCY` to tune paired export lanes; it defaults to `2`. Use `--targets` to build specific outputs:

```bash
npm run catalog:build -- --force-build
npm run catalog:build -- --targets public/glb/raspberry_pi_5.glb,public/png/raspberry_pi_5.png
```

For large batches, put targets in a newline-delimited file. Blank lines and lines beginning with `#` are ignored. Entries can be part ids, bare filenames, absolute or relative paths, or `catalog/step/{id}.step` paths:

```bash
find catalog/step -name '*.step' > /tmp/changed-steps.txt
npm run catalog:build -- --targets-file /tmp/changed-steps.txt
npm run catalog:build -- --targets @/tmp/changed-steps.txt
```

Full metadata rewrites belong to `node scripts/generate-catalog.mjs`.

Verify that committed generated files and assets are current without rewriting anything:

```bash
npm run catalog:check
```

## Preview Assets

GLB and PNG previews live in the Cloudflare R2 bucket `step-parts-files` and are served publicly from `https://files.step.parts` (long-lived cache headers, `Access-Control-Allow-Origin: *`). API records and pages link there directly. In local dev, generated previews in `public/glb/` and `public/png/` take priority when present; missing local preview files fall back to `https://files.step.parts`. Set `STEP_PARTS_PREVIEW_BASE_URL` only when you need to override that origin. The local preview directories are ignored and should not be committed.

Objects are immutable and content-addressed: `preview/glb/{id}-{stepSha256}.glb` and `preview/png/{id}-{stepSha256}.png`.

Publishing is automatic. On every push to `main`, the **Sync Preview Assets** workflow runs `npm run catalog:sync-assets`: it checks which expected previews are missing from `files.step.parts`, generates only those, and uploads them to `https://api.step.parts/admin/preview-assets/{path}`. The upload endpoint authenticates the workflow with its short-lived GitHub Actions OIDC token (`id-token: write`) and accepts only that workflow on `main` of this repository, so no upload credential is stored anywhere. To republish by hand, run the workflow from the Actions tab. Locally, `npm run catalog:sync-assets -- --dry-run` lists what is missing and `npm run catalog:check:published` checks every expected preview is live.

## API Notes

The public API lives under `https://api.step.parts/v1`. All `/v1` responses include permissive CORS headers for external tools and agents.

`GET /v1/parts` returns `catalog` freshness metadata, `items`, pagination metadata, active filters, and facet counts. Unfiltered results start with a fixed 100-part showcase, then continue in stable source catalog order. Filtered results are ordered by stable source catalog order. Facet counts are global unless a category is selected; then `tag`, `family`, and `standard` facets are scoped to the selected categories while category options stay global.

Query parameters:

- `q`: metadata search across names, tags, aliases, standards, product/source URLs, and attributes
- `tag`: repeated supplemental tag filter for reusable type, function, material, interface, or feature labels
- `category`, `family`, `standard`: repeated filters for dedicated metadata fields
- `page`: 1-based page number
- `pageSize`: API requests default to 100 and are capped at 500; the web directory defaults to 100

Additional machine-readable surfaces:

- `https://api.step.parts/v1/openapi.json`: OpenAPI 3.1 contract for the query API, single-part lookup, compact index, and schema endpoint
- `https://api.step.parts/v1/catalog/schema`: JSON Schema plus field definitions, filter semantics, result ordering, and per-family attribute definitions
- `https://api.step.parts/v1/catalog/parts.index.json`: compact id/name/facet discovery index for cheap agent lookups before fetching details
- `https://api.step.parts/v1/parts/{id}`: single-part lookup with absolute `pageUrl`, `apiUrl`, `glbUrl`, `pngUrl`, and environment-aware `stepUrl`

Common agent lookups:

- Resolve aliases: `https://api.step.parts/v1/parts?q=SHCS`
- Search attribute keys and values: `https://api.step.parts/v1/parts?q=lengthMm%2012`
- Find ISO 4762 socket head cap screws: `https://api.step.parts/v1/parts?category=fastener&family=socket-head-cap-screw&standard=ISO%204762`
- Fetch one part and then download its STEP file from `stepUrl`: `https://api.step.parts/v1/parts/din913_set_screw_m3x3`

## Verification

```bash
npm run check
```

`npm run check` runs the non-mutating catalog check, ESLint, and a production build. For faster local commit checks, install the repository hook once:

```bash
npm run hooks:install
```

The pre-commit hook runs `npm run check:commit`, which verifies generated catalog/assets and linting without the slower production build. GitHub Actions runs `npm run check:pr` on pull requests without LFS hydration, and `npm run check:main` on pushes to `main` with changed STEP-content validation.

## Git LFS

STEP/STP assets in `catalog/step` are tracked by Git LFS through `.gitattributes`. GLB/PNG previews are published to `files.step.parts` and are not committed. CI and deployment builds do not download LFS objects; the app only needs `catalog/parts.sqlite`. Full catalog validation is a local operation, and preview generation hydrates just the STEP files it needs.

Canonical STEP files live in `catalog/step` so local development and catalog validation read the same files used to generate `catalog/parts.sqlite`. Production STEP URLs use GitHub LFS media instead of deployed static files. Production builds pin the commit being deployed (`WORKERS_CI_COMMIT_SHA` in Cloudflare Workers Builds, else `git rev-parse HEAD`), falling back to `main`; set `STEP_PARTS_GITHUB_REF` to override the ref, and set `STEP_PARTS_GITHUB_REPOSITORY` or `STEP_PARTS_GITHUB_OWNER` plus `STEP_PARTS_GITHUB_REPO` to override the repository. Set `STEP_PARTS_STEP_ASSET_MODE=local` only for a production-like local run that should serve checked-out STEP files directly.

See `.env.example` for the supported deployment environment variables.

## Deployment

The app runs on Cloudflare Workers as the Worker `step-parts`, built with [OpenNext](https://opennext.js.org/cloudflare) (`open-next.config.ts`, `wrangler.jsonc`). Cloudflare Workers Builds deploys every push to `main`; other branches and pull requests get a preview URL.

- `step.parts`, `www.step.parts`, and `api.step.parts` are custom domains of the same Worker. `step.parts` redirects to `https://www.step.parts` (307, path and query kept); `api.step.parts` serves the `/v1` API routes, and the app's CORS headers allow browser and non-browser clients to call them directly. The production origins are the defaults, so no environment variables are required.
- The catalog is read from `catalog/parts.sqlite` at build time: `node scripts/runtime-catalog.mjs` (run by `npm run dev`, `npm run build`, and `node scripts/generate-catalog.mjs`) writes a compact JSON copy to `public/_catalog/parts.json`, which the Worker loads once per isolate through its static assets binding and queries in memory.
- `npm run preview` builds and runs the Worker locally; `npm run deploy` builds and deploys it with Wrangler (Cloudflare credentials from the environment). Deploy only commits that are pushed, since production STEP URLs pin the deployed commit.
