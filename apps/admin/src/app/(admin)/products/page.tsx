"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, LayoutGrid, Plus } from "lucide-react";
import type { AdminCategoryRow, AdminProductRow, ProductTab } from "@sidi/shared";
import { Badge, Button, Checkbox, SelectField, TextField, Toggle } from "@sidi/ui";
import { api } from "@/lib/api";
import { leafOptions } from "@/lib/categories";
import { formatNaira, toKobo } from "@/lib/format";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ChipTabs, ErrorNote, Loading, Modal, PageHeader, Pagination, SelectChip } from "@/components/ui";
import table from "@/components/table.module.css";
import styles from "./products.module.css";

const PAGE_SIZE = 20;

/** "Admin: Products" */
export default function ProductsPage() {
  const router = useRouter();
  const { branch, setBranch, session, isMain } = useAdmin();
  const [tab, setTab] = useState<ProductTab>("all");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  // Inventory's "Review" (products not matched) opens "Add product".
  useEffect(() => {
    if (window.location.search.includes("add=1")) setAdding(true);
  }, []);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const query = { tab, category: category || null, branch, page };
  const { data, error: loadError, reload, setData } = useLoad(() => api.products(query), JSON.stringify(query));
  const { data: categories } = useLoad(() => api.categories(), "categories");

  const sync = async () => {
    setSyncNote("Syncing…");
    try {
      const result = await api.syncNow();
      setSyncNote(
        `Synced ${result.synced} products${result.unmatched ? `, ${result.unmatched} new SKUs to review` : ""}.`,
      );
      await reload();
    } catch (caught) {
      setSyncNote(null);
      setError(caught instanceof Error ? caught.message : "Sync failed.");
    }
  };

  const toggle = async (row: AdminProductRow, on: boolean) => {
    setError(null);
    setData((current) =>
      current
        ? { ...current, rows: current.rows.map((r) => (r.id === row.id ? { ...r, onWebsite: on } : r)) }
        : current,
    );
    try {
      await api.updateProduct(row.id, { onWebsite: on });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't change that.");
      await reload();
    }
  };

  return (
    <>
      <PageHeader
        title="Products"
        subtitle={data ? `${data.total.toLocaleString("en-NG")} products  ·  ${data.categoryCount} categories` : " "}
        actions={
          <>
            <Link href="/products/categories" className={styles.tonalLink}>
              <LayoutGrid aria-hidden strokeWidth={2} />
              Manage categories
            </Link>
            {isMain && (
              <Button
                variant="brand"
                size="medium"
                icon={<Plus aria-hidden strokeWidth={2} />}
                onClick={() => setAdding(true)}
              >
                Add product
              </Button>
            )}
          </>
        }
      />
      <div className={styles.sync}>
        <CircleCheck aria-hidden strokeWidth={2} />
        <div>
          <strong>Prices and stock sync from your stock system</strong>
          <span>
            {syncNote ??
              `${data?.lastSync ? `Last synced ${data.lastSync}.` : "Not synced yet."} Photos, descriptions and website settings are managed here.`}
          </span>
        </div>
        {isMain && (
          <button type="button" className={styles.syncNow} onClick={sync}>
            Sync now
          </button>
        )}
      </div>
      {(loadError || error) && <ErrorNote>{loadError ?? error}</ErrorNote>}
      <Card flush>
        <div className={table.toolbar}>
          <ChipTabs
            label="Products"
            value={tab}
            onChange={(next) => {
              setTab(next);
              setPage(1);
            }}
            options={(
              [
                ["all", "All"],
                ["on_website", "On website"],
                ["hidden", "Hidden"],
                ["low_stock", "Low stock"],
                ["out_of_stock", "Out of stock"],
              ] as const
            ).map(([value, label]) => ({
              value,
              label: data ? `${label} (${data.counts[value].toLocaleString("en-NG")})` : label,
            }))}
          />
          <div className={table.filters}>
            <SelectChip
              label="Category"
              value={category}
              onChange={(next) => {
                setCategory(next);
                setPage(1);
              }}
              options={[
                { value: "", label: "Category" },
                ...(categories ?? []).map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
            {isMain ? (
              <SelectChip
                label="Branch"
                value={branch ?? ""}
                onChange={(next) => setBranch(next || null)}
                options={[
                  { value: "", label: "Branch" },
                  ...session.branches.map((b) => ({ value: b.id, label: b.name })),
                ]}
              />
            ) : null}
          </div>
        </div>
        {!data ? (
          !loadError && <Loading />
        ) : (
          <>
            <table className={table.table}>
              <thead>
                <tr>
                  <th>Product</th>
                  <th style={{ width: 150 }}>Category</th>
                  <th style={{ width: 120 }}>Price</th>
                  <th style={{ width: 190 }}>Stock{branch ? "" : " (all branches)"}</th>
                  <th style={{ width: 130 }}>On website</th>
                  <th style={{ width: 60 }}>
                    <span className="visually-hidden">Edit</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && (
                  <tr className={table.empty}>
                    <td colSpan={6}>No products here.</td>
                  </tr>
                )}
                {data.rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <span className={table.product}>
                        {row.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- catalogue images come from the API host
                          <img src={row.imageUrl} alt="" className={table.thumb} />
                        ) : (
                          <span className={table.thumb} />
                        )}
                        <span className={styles.name}>
                          <Link href={`/products/${row.id}`}>{row.name}</Link>
                          <span className={styles.tags}>
                            SKU {row.sku}
                            {row.tags.map((tag) => (
                              <Badge key={tag} tone="neutral" className={styles.tag}>
                                {tag}
                              </Badge>
                            ))}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td>{row.category}</td>
                    <td>
                      <span className={styles.price}>
                        <strong className={row.compareAtPrice ? styles.sale : undefined}>
                          {formatNaira(row.price)}
                        </strong>
                        {row.compareAtPrice && <s>{formatNaira(row.compareAtPrice)}</s>}
                      </span>
                    </td>
                    <td>
                      <span className={table.two}>
                        <span
                          className={
                            row.stockTone === "warning"
                              ? table.warning
                              : row.stockTone === "error"
                                ? table.error
                                : undefined
                          }
                        >
                          {row.stockLabel}
                        </span>
                        <span>{row.stockDetail}</span>
                      </span>
                    </td>
                    <td>
                      <span className={styles.onSite}>
                        <Toggle
                          label={`Show ${row.name} on the website`}
                          checked={row.onWebsite}
                          disabled={!isMain}
                          onChange={(event) => void toggle(row, event.target.checked)}
                        />
                        <span>{row.onWebsite ? "On" : "Hidden"}</span>
                      </span>
                    </td>
                    <td>
                      <Link href={`/products/${row.id}`} className={table.link}>
                        Edit
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination
              page={data.page}
              pageCount={data.pageCount}
              total={data.counts[tab]}
              pageSize={PAGE_SIZE}
              noun="products"
              onPage={setPage}
            />
          </>
        )}
      </Card>
      {adding && (
        <AddProduct
          categories={categories ?? []}
          onClose={() => setAdding(false)}
          onAdded={(id) => router.push(`/products/${id}`)}
        />
      )}
    </>
  );
}

function AddProduct({
  categories,
  onClose,
  onAdded,
}: {
  categories: AdminCategoryRow[];
  onClose: () => void;
  onAdded: (id: string) => void;
}) {
  const options = leafOptions(categories);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState(options[0]?.value ?? "");
  const [price, setPrice] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [variantName, setVariantName] = useState("");
  const [soldByWeight, setSoldByWeight] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: inventory } = useLoad(() => api.inventory({ tab: "all" }), "unmatched");
  const unmatched = inventory?.sync.unmatched ?? [];

  const money = (value: string) => (value ? `₦${Number(value).toLocaleString("en-NG")}` : "");
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { id } = await api.createProduct({
        sku: sku.trim(),
        name: name.trim(),
        categoryId,
        price: toKobo(price),
        salePrice: salePrice ? toKobo(salePrice) : null,
        variantName: variantName.trim() || undefined,
        soldByWeight,
      });
      onAdded(id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't add the product.");
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Add product"
      description="Use the SKU from your stock system so prices and stock sync. It starts hidden until you add photos."
      onClose={onClose}
    >
      {unmatched.length > 0 && (
        <SelectField
          label="New SKU from the last sync"
          value=""
          onChange={(event) => {
            const found = unmatched.find((u) => u.sku === event.target.value);
            if (found) {
              setSku(found.sku);
              setName(found.name.charAt(0) + found.name.slice(1).toLowerCase());
            }
          }}
          placeholder="Choose one, or type it below"
          options={unmatched.map((u) => ({ value: u.sku, label: `${u.sku} · ${u.name}` }))}
        />
      )}
      <div className={styles.row}>
        <TextField label="SKU" value={sku} onChange={(event) => setSku(event.target.value)} />
        <TextField
          label="Pack or size (optional)"
          placeholder="Pack of 4"
          value={variantName}
          onChange={(event) => setVariantName(event.target.value)}
        />
      </div>
      <TextField label="Product name" value={name} onChange={(event) => setName(event.target.value)} />
      <SelectField
        label="Category"
        value={categoryId}
        onChange={(event) => setCategoryId(event.target.value)}
        options={options}
      />
      <div className={styles.row}>
        <TextField
          label="Price"
          inputMode="numeric"
          value={money(price)}
          placeholder="₦0"
          onChange={(event) => setPrice(event.target.value.replace(/[^\d]/g, ""))}
        />
        <TextField
          label="Sale price (optional)"
          inputMode="numeric"
          value={money(salePrice)}
          placeholder="₦0"
          onChange={(event) => setSalePrice(event.target.value.replace(/[^\d]/g, ""))}
        />
      </div>
      <Checkbox
        label="Sold by weight (priced at packing)"
        checked={soldByWeight}
        onChange={(event) => setSoldByWeight(event.target.checked)}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="brand" onClick={submit} disabled={busy || !sku.trim() || !name.trim() || !price}>
          {busy ? "Adding…" : "Add product"}
        </Button>
      </div>
    </Modal>
  );
}
