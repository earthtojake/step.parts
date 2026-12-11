import { apiOptions } from "@/lib/api-response";
import { freshnessHeaders } from "@/lib/catalog-metadata";
import { buildCatalogSchema } from "@/lib/catalog-schema";

export function OPTIONS() {
  return apiOptions();
}

export async function GET() {
  return Response.json(await buildCatalogSchema(), {
    headers: await freshnessHeaders("catalog-schema"),
  });
}
