import { apiOptions } from "@/lib/api-response";
import { freshnessHeaders } from "@/lib/catalog-metadata";
import { buildOpenApiSpec } from "@/lib/openapi";

export function OPTIONS() {
  return apiOptions();
}

export async function GET() {
  return Response.json(await buildOpenApiSpec(), {
    headers: await freshnessHeaders("openapi"),
  });
}
