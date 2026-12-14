import type { Metadata } from "next";
import { AisleView } from "@/components/aisle/AisleView";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { aisleFilters, searchParamsGetter, type AisleBase } from "@/lib/aisle";

export const metadata: Metadata = { title: "Deals this week" };

const BASE: AisleBase = { deals: true, defaultSort: "biggest_discount" };

/** "Aisle page (shown with Deals)". */
export default async function DealsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = searchParamsGetter(await searchParams);
  const initialPage = await safely(serverApi.products(aisleFilters(BASE, params, false)));
  return <AisleView title="Deals this week" breadcrumb={[{ label: "Deals" }]} base={BASE} initialPage={initialPage} />;
}
