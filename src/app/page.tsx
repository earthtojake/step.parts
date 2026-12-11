import { PartDirectory } from "@/components/part-directory";
import { buildCatalogJsonLd, stringifyJsonLd } from "@/lib/json-ld";
import { queryParts } from "@/lib/part-query";
import {
  DEFAULT_DIRECTORY_PART_PAGE_SIZE,
  PART_PAGE_SIZE_OPTIONS,
} from "@/lib/part-query-constants";
import { getParts } from "@/lib/parts";

type HomeProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export const dynamic = "force-dynamic";

function directorySearchParams(params: Record<string, string | string[] | undefined>) {
  const pageSize = Array.isArray(params.pageSize) ? params.pageSize[0] : params.pageSize;
  const parsedPageSize = Number.parseInt(pageSize ?? "", 10);
  const directoryPageSize = PART_PAGE_SIZE_OPTIONS.includes(
    parsedPageSize as (typeof PART_PAGE_SIZE_OPTIONS)[number],
  )
    ? parsedPageSize
    : DEFAULT_DIRECTORY_PART_PAGE_SIZE;

  return {
    ...params,
    pageSize: String(directoryPageSize),
  };
}

export default async function Home({ searchParams }: HomeProps) {
  const initialResult = await queryParts(directorySearchParams(await searchParams));
  const catalogJsonLd = buildCatalogJsonLd(await getParts());

  return (
    <main className="min-h-screen bg-background text-foreground">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: stringifyJsonLd(catalogJsonLd) }}
      />
      <PartDirectory initialResult={initialResult} />
    </main>
  );
}
