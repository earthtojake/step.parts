// Upload endpoint for generated GLB/PNG previews.
//
// The "Sync Preview Assets" GitHub Actions workflow authenticates with a
// short-lived GitHub OIDC token, so no upload credential is stored anywhere.
// Only that workflow, running on the main branch of this repository, may write;
// objects are immutable (paths are derived from each part's STEP SHA-256).
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { apiJson } from "@/lib/api-response";
import { previewAssetContentType, type PreviewAssetKind } from "@/lib/preview-assets";

const OIDC_ISSUER = "https://token.actions.githubusercontent.com";
const OIDC_JWKS_URL = `${OIDC_ISSUER}/.well-known/jwks`;
export const PREVIEW_UPLOAD_AUDIENCE = "https://api.step.parts";
const DEFAULT_REPOSITORY = "earthtojake/step.parts";
const ALLOWED_REF = "refs/heads/main";
const WORKFLOW_PATH = ".github/workflows/sync-preview-assets.yml";
const ALLOWED_EVENTS = new Set(["push", "workflow_dispatch"]);
const CLOCK_SKEW_SECONDS = 60;
const MAX_UPLOAD_BYTES = 95 * 1024 * 1024;
const CACHE_CONTROL = "public, max-age=31536000";
const ASSET_KEY_PATTERN = /^preview\/(glb|png)\/[a-z0-9_]+-[a-f0-9]{64}\.(glb|png)$/;

type Jwk = JsonWebKey & { kid?: string };
type OidcClaims = Record<string, unknown>;

const jwksCache: { keys?: Jwk[]; fetchedAt?: number } = {};

function uploadRepository() {
  return process.env.STEP_PARTS_UPLOAD_REPOSITORY?.trim() || DEFAULT_REPOSITORY;
}

function base64UrlDecode(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function decodeJsonSegment(value: string) {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(value))) as Record<string, unknown>;
}

async function fetchJwks(force: boolean) {
  const fresh = jwksCache.fetchedAt && Date.now() - jwksCache.fetchedAt < 60_000;
  if (jwksCache.keys && (!force || fresh)) {
    return jwksCache.keys;
  }

  const response = await fetch(OIDC_JWKS_URL);
  if (!response.ok) {
    throw new Error(`GitHub OIDC keys unavailable: ${response.status}`);
  }

  const body = (await response.json()) as { keys?: Jwk[] };
  jwksCache.keys = body.keys ?? [];
  jwksCache.fetchedAt = Date.now();
  return jwksCache.keys;
}

async function signingKey(kid: string) {
  let jwk = (await fetchJwks(false)).find((key) => key.kid === kid);
  jwk ??= (await fetchJwks(true)).find((key) => key.kid === kid);
  if (!jwk) {
    return null;
  }

  return crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
}

function hasAudience(claims: OidcClaims) {
  const audience = claims.aud;
  return Array.isArray(audience) ? audience.includes(PREVIEW_UPLOAD_AUDIENCE) : audience === PREVIEW_UPLOAD_AUDIENCE;
}

async function verifyOidcToken(token: string): Promise<OidcClaims | null> {
  const segments = token.split(".");
  if (segments.length !== 3) {
    return null;
  }

  const [encodedHeader, encodedPayload, encodedSignature] = segments;
  let header: Record<string, unknown>;
  let claims: OidcClaims;
  try {
    header = decodeJsonSegment(encodedHeader);
    claims = decodeJsonSegment(encodedPayload);
  } catch {
    return null;
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string") {
    return null;
  }

  const key = await signingKey(header.kid);
  if (!key) {
    return null;
  }

  const verified = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    base64UrlDecode(encodedSignature),
    new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`),
  );
  if (!verified) {
    return null;
  }

  const now = Math.floor(Date.now() / 1000);
  const repository = uploadRepository();
  const valid =
    claims.iss === OIDC_ISSUER &&
    hasAudience(claims) &&
    typeof claims.exp === "number" &&
    claims.exp > now - CLOCK_SKEW_SECONDS &&
    (typeof claims.nbf !== "number" || claims.nbf <= now + CLOCK_SKEW_SECONDS) &&
    claims.repository === repository &&
    claims.ref === ALLOWED_REF &&
    claims.job_workflow_ref === `${repository}/${WORKFLOW_PATH}@${ALLOWED_REF}` &&
    typeof claims.event_name === "string" &&
    ALLOWED_EVENTS.has(claims.event_name);

  return valid ? claims : null;
}

function validPreviewBytes(kind: PreviewAssetKind, body: ArrayBuffer) {
  const bytes = new Uint8Array(body);

  if (kind === "png") {
    const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return bytes.length > signature.length && signature.every((byte, index) => bytes[index] === byte);
  }

  if (bytes.length < 20) {
    return false;
  }

  const view = new DataView(body);
  return (
    view.getUint32(0, true) === 0x46546c67 &&
    view.getUint32(4, true) === 2 &&
    view.getUint32(8, true) === body.byteLength
  );
}

function jsonError(message: string, status: number) {
  return apiJson({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function putPreviewAsset(request: Request, key: string) {
  const match = ASSET_KEY_PATTERN.exec(key);
  if (!match || match[1] !== match[2]) {
    return jsonError("Unsupported preview asset path", 400);
  }
  const kind = match[1] as PreviewAssetKind;

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length).trim() : "";
  if (!token || !(await verifyOidcToken(token))) {
    return jsonError("Unauthorized", 401);
  }

  const bucket = getCloudflareContext().env.PREVIEW_ASSETS;
  if (!bucket) {
    return jsonError("Preview asset storage is not configured", 503);
  }

  const sha256 = request.headers.get("x-content-sha256")?.trim().toLowerCase() ?? "";
  if (!/^[a-f0-9]{64}$/.test(sha256)) {
    return jsonError("x-content-sha256 header is required", 400);
  }

  const declaredLength = Number(request.headers.get("content-length") ?? "0");
  if (declaredLength > MAX_UPLOAD_BYTES) {
    return jsonError("Preview asset is too large", 413);
  }

  const existing = await bucket.head(key);
  if (existing) {
    return apiJson({ status: "exists", key, size: existing.size }, { headers: { "Cache-Control": "no-store" } });
  }

  const body = await request.arrayBuffer();
  if (body.byteLength === 0 || body.byteLength > MAX_UPLOAD_BYTES) {
    return jsonError("Preview asset is empty or too large", 400);
  }

  if (!validPreviewBytes(kind, body)) {
    return jsonError(`Body is not a valid ${kind.toUpperCase()} file`, 400);
  }

  try {
    await bucket.put(key, body, {
      httpMetadata: {
        contentType: previewAssetContentType(kind),
        cacheControl: CACHE_CONTROL,
      },
      sha256,
    });
  } catch {
    return jsonError("Upload rejected: checksum mismatch or storage error", 422);
  }

  return apiJson({ status: "uploaded", key, size: body.byteLength }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
