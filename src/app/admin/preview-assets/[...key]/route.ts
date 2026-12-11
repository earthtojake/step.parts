import { putPreviewAsset } from "@/lib/preview-asset-upload";

type PreviewAssetRouteContext = {
  params: Promise<{
    key: string[];
  }>;
};

export async function PUT(request: Request, { params }: PreviewAssetRouteContext) {
  const { key } = await params;
  return putPreviewAsset(request, key.join("/"));
}
