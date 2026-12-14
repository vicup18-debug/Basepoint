import { Suspense } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  const [categories, menus, active] = await Promise.all([
    safely(serverApi.categories()),
    safely(serverApi.categoryMenu()),
    safely(serverApi.activeOrder()),
  ]);
  return (
    <Suspense>
      <AppShell categories={categories ?? []} menus={menus ?? []} activeOrderCount={active?.activeCount ?? 0}>
        {children}
      </AppShell>
    </Suspense>
  );
}
