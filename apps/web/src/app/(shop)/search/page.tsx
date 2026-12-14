import type { Metadata } from "next";
import { AisleView } from "@/components/aisle/AisleView";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { aisleFilters, searchParamsGetter, type AisleBase } from "@/lib/aisle";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = searchParamsGetter(await searchParams)
    .get("q")
    ?.trim();
  return { title: q ? `Results for "${q}"` : "Search" };
}

/** "Search results" and "Search: no results". */
export default async function SearchPage({ searchParams }: Props) {
  const params = searchParamsGetter(await searchParams);
  const q = params.get("q")?.trim() || undefined;
  const base: AisleBase = { q, defaultSort: q ? "relevance" : "featured" };
  const initialPage = await safely(serverApi.products(aisleFilters(base, params, false)));
  return (
    <AisleView
      key={q ?? ""}
      title={q ? `Results for "${q}"` : "All products"}
      breadcrumb={[{ label: "Search" }]}
      base={base}
      initialPage={initialPage}
      chipCounts
    />
  );
}
