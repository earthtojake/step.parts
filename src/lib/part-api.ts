import type { NextRequest } from "next/server";
import { serializePartForAgent } from "@/lib/agent-parts";
import { apiJson } from "@/lib/api-response";
import { queryParts } from "@/lib/part-query";
import { getPart } from "@/lib/parts";

function jsonError(message: string, status: number) {
  return apiJson({ error: message }, { status });
}

export async function listPartsResponse(request: NextRequest) {
  return apiJson(await queryParts(request.nextUrl.searchParams), {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function partResponse(partId: string) {
  const part = await getPart(partId);

  if (!part) {
    return jsonError("Part not found", 404);
  }

  return apiJson(serializePartForAgent(part), {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
