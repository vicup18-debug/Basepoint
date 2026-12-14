import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AisleView } from "@/components/aisle/AisleView";
import { ApiError, safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { aisleFilters, searchParamsGetter, type AisleBase } from "@/lib/aisle";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function loadCategory(slug: string) {
  try {
    return await serverApi.category(slug);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const category = await safely(serverApi.category(slug));
  return { title: category?.name ?? "Category" };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const category = await loadCategory(slug);
  const base: AisleBase = { category: category.slug, defaultSort: "featured" };
  const initialPage = await safely(
    serverApi.products(aisleFilters(base, searchParamsGetter(await searchParams), true)),
  );
  const breadcrumb = category.parent
    ? [{ label: category.parent.name, href: `/c/${category.parent.slug}` }, { label: category.name }]
    : [{ label: category.name }];
  return (
    <AisleView
      key={category.slug}
      title={category.name}
      breadcrumb={breadcrumb}
      base={base}
      category={category}
      initialPage={initialPage}
    />
  );
}
