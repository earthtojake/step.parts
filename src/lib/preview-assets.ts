import { existsSync } from "node:fs";
import path from "node:path";

export const PREVIEW_BASE_URL_ENV = "STEP_PARTS_PREVIEW_BASE_URL";
export const DEFAULT_PREVIEW_BASE_URL = "https://files.step.parts";

export type PreviewAssetKind = "glb" | "png";

const ASSET_CONFIG: Record<PreviewAssetKind, { extension: string; contentType: string }> = {
  glb: { extension: "glb", contentType: "model/gltf-binary" },
  png: { extension: "png", contentType: "image/png" },
};

export function previewAssetContentType(kind: PreviewAssetKind) {
  return ASSET_CONFIG[kind].contentType;
}

export function previewAssetPath(kind: PreviewAssetKind, id: string, stepSha256: string) {
  if (!/^[a-z0-9_]+$/.test(id)) {
    throw new Error(`Unsupported preview asset id: ${id}`);
  }

  if (!/^[a-f0-9]{64}$/.test(stepSha256)) {
    throw new Error(`Unsupported preview asset STEP SHA-256 for ${id}: ${stepSha256}`);
  }

  const { extension } = ASSET_CONFIG[kind];
  return `preview/${kind}/${id}-${stepSha256}.${extension}`;
}

function normalizeBaseUrl(value: string | undefined) {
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

function localPreviewUrl(kind: PreviewAssetKind, id: string) {
  const { extension } = ASSET_CONFIG[kind];
  return `/${kind}/${id}.${extension}`;
}

function localPreviewPath(kind: PreviewAssetKind, id: string) {
  const { extension } = ASSET_CONFIG[kind];
  return path.join(process.cwd(), "public", kind, `${id}.${extension}`);
}

function localPreviewAssetsEnabled() {
  return process.env.NODE_ENV === "development";
}

export function previewAssetUrl(kind: PreviewAssetKind, id: string, stepSha256: string) {
  if (localPreviewAssetsEnabled() && existsSync(localPreviewPath(kind, id))) {
    return localPreviewUrl(kind, id);
  }

  const base = normalizeBaseUrl(process.env[PREVIEW_BASE_URL_ENV]) ?? DEFAULT_PREVIEW_BASE_URL;
  return new URL(previewAssetPath(kind, id, stepSha256), `${base}/`).toString();
}
