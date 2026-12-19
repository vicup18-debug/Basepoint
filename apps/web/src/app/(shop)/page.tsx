import { ActiveOrderBanner } from "@/components/home/ActiveOrderBanner";
import { CategoryTiles } from "@/components/home/CategoryTiles";
import { CouponsRow } from "@/components/home/CouponsRow";
import { PromoTiles } from "@/components/home/PromoTiles";
import { Welcome } from "@/components/home/Welcome";
import { ProductSection } from "@/components/product/ProductGrid";
import { StoreOpeningSoon, StoreUnavailable } from "@/components/StoreUnavailable";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import styles from "@/components/home/Home.module.css";

function greetingFor(date: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Africa/Lagos" }).format(date),
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** Home, signed in ("Home") and signed out ("Home (signed out)"). */
export default async function HomePage() {
  const [feed, me, active] = await Promise.all([
    safely(serverApi.home()),
    safely(serverApi.me()),
    safely(serverApi.activeOrder()),
  ]);
  const shopper = me?.shopper ?? null;
  const sections = feed?.sections.filter((section) => section.products.length > 0) ?? [];

  const content = (
    <>
      {shopper ? (
        <>
          <div className={styles.greeting}>
            <h1 className={styles.greetingTitle}>
              {greetingFor(new Date())}, {shopper.firstName}
            </h1>
            <p className={styles.greetingSub}>Everything you need, under one roof.</p>
          </div>
          {active?.order && <ActiveOrderBanner order={active.order} />}
          <PromoTiles />
          {feed && <CouponsRow coupons={feed.coupons} />}
        </>
      ) : (
        <>
          <Welcome />
          {feed && <CategoryTiles categories={feed.categories} />}
          {feed && <CouponsRow coupons={feed.coupons} />}
        </>
      )}

      {feed && sections.length === 0 ? (
        <StoreOpeningSoon />
      ) : feed ? (
        sections.map((section) => (
          <ProductSection
            key={section.key}
            title={section.title}
            linkLabel={section.linkLabel}
            linkHref={section.linkHref}
            products={section.products}
          />
        ))
      ) : (
        <StoreUnavailable />
      )}
    </>
  );
  // The signed-out Home is spaced a little wider than the signed-in one (28px top, 36px between sections).
  return shopper ? content : <div className={styles.signedOut}>{content}</div>;
}
