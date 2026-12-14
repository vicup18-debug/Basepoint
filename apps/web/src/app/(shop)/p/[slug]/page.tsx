import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductDetail } from "@/components/product/ProductDetail";
import { ProductSection } from "@/components/product/ProductGrid";
import { ApiError } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import styles from "@/components/product/ProductPage.module.css";

type Props = { params: Promise<{ slug: string }> };

async function load(slug: string) {
  return serverApi.product(slug).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const detail = await serverApi.product(slug).catch(() => null);
  return detail
    ? { title: detail.product.name, description: detail.description ?? undefined }
    : { title: "Product not found" };
}

/** "Product page (sidebar collapsed)" and "Product page: sold by weight". */
export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const detail = await load(slug);
  const { product, category, subcategory } = detail;

  return (
    <div className={styles.page}>
      <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
        <Link href="/" prefetch={false}>
          Home
        </Link>
        <span aria-hidden>/</span>
        <Link href={`/c/${category.slug}`} prefetch={false}>
          {category.name}
        </Link>
        {subcategory && (
          <>
            <span aria-hidden>/</span>
            <Link href={`/c/${subcategory.slug}`} prefetch={false}>
              {subcategory.name}
            </Link>
          </>
        )}
        <span aria-hidden>/</span>
        <span aria-current="page">{product.name}</span>
      </nav>

      <ProductDetail detail={detail} />

      {detail.description && (
        <section className={styles.card} aria-labelledby="details-heading">
          <h2 id="details-heading" className={styles.cardTitle}>
            Product details
          </h2>
          <p className={styles.description}>{detail.description}</p>
        </section>
      )}

      {(detail.keyFeatures.length > 0 || detail.boxContents.length > 0) && (
        <section className={styles.card} aria-labelledby="specs-heading">
          <h2 id="specs-heading" className={styles.cardTitle}>
            Specifications
          </h2>
          <div className={styles.specs}>
            {detail.keyFeatures.length > 0 && (
              <div className={styles.spec}>
                <h3 className={styles.specTitle}>Key features</h3>
                <ul>
                  {detail.keyFeatures.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
              </div>
            )}
            {detail.boxContents.length > 0 && (
              <div className={styles.spec}>
                <h3 className={styles.specTitle}>{detail.boxLabel}</h3>
                <ul>
                  {detail.boxContents.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      {detail.related.length > 0 && (
        <div className={styles.related}>
          <ProductSection title="You might also like" products={detail.related} columns={6} />
        </div>
      )}
    </div>
  );
}
