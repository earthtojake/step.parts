export const PREVIEW_BASE_URL_ENV = "STEP_PARTS_PREVIEW_BASE_URL";
export const DEFAULT_PREVIEW_BASE_URL = "https://files.step.parts";
export const PREVIEW_UPLOAD_URL_ENV = "STEP_PARTS_PREVIEW_UPLOAD_URL";
export const DEFAULT_PREVIEW_UPLOAD_URL = "https://api.step.parts/admin/preview-assets";
export const PREVIEW_UPLOAD_AUDIENCE = "https://api.step.parts";
export const PREVIEW_ASSET_PREFIX = "preview";
export const PREVIEW_CACHE_CONTROL = "public, max-age=31536000";

const ASSET_CONFIG = {
  glb: {
    extension: "glb",
    contentType: "model/gltf-binary",
  },
  png: {
    extension: "png",
    contentType: "image/png",
  },
};

export function assertPreviewAssetKind(kind) {
  if (!Object.hasOwn(ASSET_CONFIG, kind)) {
    throw new Error(`Unsupported preview asset kind: ${kind}`);
  }
}

export function previewAssetPath(kind, id, stepSha256) {
  assertPreviewAssetKind(kind);

  if (!/^[a-z0-9_]+$/.test(id)) {
    throw new Error(`Unsupported preview asset id: ${id}`);
  }

  if (!/^[a-f0-9]{64}$/.test(stepSha256)) {
    throw new Error(`Unsupported preview asset STEP SHA-256 for ${id}: ${stepSha256}`);
  }

  const { extension } = ASSET_CONFIG[kind];
  return `${PREVIEW_ASSET_PREFIX}/${kind}/${id}-${stepSha256}.${extension}`;
}

export function previewAssetContentType(kind) {
  assertPreviewAssetKind(kind);
  return ASSET_CONFIG[kind].contentType;
}

export function normalizeBaseUrl(value) {
  const candidate = value?.trim();
  if (!candidate) {
    return null;
  }

  const url = new URL(candidate);
  url.search = "";
  url.hash = "";
  url.pathname = url.pathname.replace(/\/+$/g, "");
  return url.toString().replace(/\/+$/g, "");
}

export function previewBaseUrl() {
  return normalizeBaseUrl(process.env[PREVIEW_BASE_URL_ENV]) ?? DEFAULT_PREVIEW_BASE_URL;
}

export function previewUploadUrl() {
  return normalizeBaseUrl(process.env[PREVIEW_UPLOAD_URL_ENV]) ?? DEFAULT_PREVIEW_UPLOAD_URL;
}

export function previewAssetUrl(baseUrl, assetPath) {
  return new URL(assetPath, `${normalizeBaseUrl(baseUrl)}/`).toString();
}

async function headPublishedAsset(baseUrl, assetPath, attempts = 6) {
  // A unique query string keeps edge-cached 404s from hiding a fresh upload.
  const url = `${previewAssetUrl(baseUrl, assetPath)}?check=${Date.now().toString(36)}`;

  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { method: "HEAD" });
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }
      return { size: Number(response.headers.get("content-length") ?? 0) };
    } catch (error) {
      if (attempt >= attempts) {
        const cause = error.cause ? ` (${error.cause.code ?? error.cause.message ?? error.cause})` : "";
        throw new Error(`${assetPath}: published preview check failed: ${error.message}${cause}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}

// Returns a Map of published asset path -> { size } for the given paths.
export async function readPublishedPreviewAssets(assetPaths, { baseUrl = previewBaseUrl(), concurrency = 16 } = {}) {
  const published = new Map();
  let index = 0;

  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (index < assetPaths.length) {
        const assetPath = assetPaths[index];
        index += 1;
        const result = await headPublishedAsset(baseUrl, assetPath);
        if (result) {
          published.set(assetPath, result);
        }
      }
    }),
  );

  return published;
}
