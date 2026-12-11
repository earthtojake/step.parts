// Bindings declared in wrangler.jsonc.
interface PreviewAssetObject {
  key: string;
  size: number;
}

interface PreviewAssetBucket {
  head(key: string): Promise<PreviewAssetObject | null>;
  put(
    key: string,
    value: ArrayBuffer,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
      sha256?: string;
    },
  ): Promise<PreviewAssetObject | null>;
}

interface CloudflareEnv {
  PREVIEW_ASSETS?: PreviewAssetBucket;
}
