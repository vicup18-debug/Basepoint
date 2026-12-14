import type { Metadata } from "next";
import { AisleView } from "@/components/aisle/AisleView";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { aisleFilters, searchParamsGetter, type AisleBase } from "@/lib/aisle";

export const metadata: Metadata = { title: "Popular this week" };

const BASE: AisleBase = { defaultSort: "featured" };

/** "View all" from Popular this week: the aisle layout, most popular first. */
export default async function PopularPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = searchParamsGetter(await searchParams);
  const initialPage = await safely(serverApi.products(aisleFilters(BASE, params, false)));
  return (
    <AisleView title="Popular this week" breadcrumb={[{ label: "Popular" }]} base={BASE} initialPage={initialPage} />
  );
}
