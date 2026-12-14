"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, SelectField, TextField } from "@sidi/ui";
import { api, type NewVariant } from "@/lib/api";
import { categoryOptions } from "@/lib/categories";
import { toKobo } from "@/lib/format";
import { useVendor } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, Notice, PageHeader, TextArea } from "@/components/ui";
import styles from "../products.module.css";
import form from "./new.module.css";

interface Row {
  variantName: string;
  price: string;
  compareAt: string;
  stock: string;
  sku: string;
}
const blank = (): Row => ({ variantName: "", price: "", compareAt: "", stock: "0", sku: "" });

/** "Add a product": the basics and at least one thing to buy. Photos come next. */
export default function NewProductPage() {
  const router = useRouter();
  const { session, readOnly } = useVendor();
  const categories = useLoad(() => api.categories(), "categories");
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [brand, setBrand] = useState("");
  const [description, setDescription] = useState("");
  const [rows, setRows] = useState<Row[]>([blank()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canSell = session.vendor.status === "approved" && !readOnly;
  const setRow = (index: number, key: keyof Row, value: string) =>
    setRows((current) => current.map((row, at) => (at === index ? { ...row, [key]: value } : row)));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2 || !categoryId) {
      setError("Enter the product name and choose a category.");
      return;
    }
    const variants: NewVariant[] = [];
    for (const row of rows) {
      const price = toKobo(row.price);
      const compare = toKobo(row.compareAt);
      if (!row.variantName.trim() || price <= 0) {
        setError("Every option needs a name and a price.");
        return;
      }
      if (compare && compare <= price) {
        setError("The “was” price must be higher than the price.");
        return;
      }
      variants.push({
        variantName: row.variantName.trim(),
        price,
        stock: Math.max(0, Math.floor(Number(row.stock) || 0)),
        ...(compare ? { compareAtPrice: compare } : {}),
        ...(row.sku.trim() ? { sku: row.sku.trim() } : {}),
      });
    }
    setBusy(true);
    setError(null);
    try {
      const product = await api.createProduct({
        name: name.trim(),
        categoryId,
        variants,
        ...(brand.trim() ? { brand: brand.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      router.replace(`/products/${product.id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't save that product. Try again.");
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Add a product"
        back={{ label: "Products", href: "/products" }}
        subtitle="You'll add photos next, then send it for review."
      />
      {!canSell && <Notice tone="info" title="Your shop needs to be approved before you can add products." />}
      {categories.loading && !categories.data ? (
        <Loading />
      ) : (
        <form onSubmit={submit} noValidate>
          <Card title="About the product">
            <div className={form.stack}>
              <TextField label="Product name" value={name} onChange={(event) => setName(event.target.value)} />
              <SelectField
                label="Category"
                placeholder="Choose a category"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
                options={categoryOptions(categories.data?.categories ?? [])}
              />
              <TextField label="Brand (optional)" value={brand} onChange={(event) => setBrand(event.target.value)} />
              <TextArea
                label="Description"
                helper="At least 20 characters before you can send it for review."
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
          </Card>
          <Card title="What you sell" description="One row for each size, colour or pack. Prices are in naira.">
            <div className={form.rows}>
              {rows.map((row, index) => (
                <div key={index} className={form.row}>
                  <TextField
                    label="Option"
                    placeholder="6 yards"
                    value={row.variantName}
                    onChange={(event) => setRow(index, "variantName", event.target.value)}
                  />
                  <TextField
                    label="Price (₦)"
                    inputMode="decimal"
                    value={row.price}
                    onChange={(event) => setRow(index, "price", event.target.value)}
                  />
                  <TextField
                    label="Was (₦)"
                    inputMode="decimal"
                    helper="Optional"
                    value={row.compareAt}
                    onChange={(event) => setRow(index, "compareAt", event.target.value)}
                  />
                  <TextField
                    label="In stock"
                    inputMode="numeric"
                    value={row.stock}
                    onChange={(event) => setRow(index, "stock", event.target.value.replace(/\D/g, ""))}
                  />
                  <TextField
                    label="Your SKU"
                    helper="Optional"
                    value={row.sku}
                    onChange={(event) => setRow(index, "sku", event.target.value)}
                  />
                  {rows.length > 1 && (
                    <Button
                      variant="ghost"
                      size="medium"
                      onClick={() => setRows((current) => current.filter((_, at) => at !== index))}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {rows.length < 20 && (
              <Button variant="secondary" size="medium" onClick={() => setRows((current) => [...current, blank()])}>
                Add another option
              </Button>
            )}
          </Card>
          {error && <ErrorNote>{error}</ErrorNote>}
          <div className={styles.bar}>
            <Button type="submit" variant="brand" disabled={busy || !canSell}>
              {busy ? "Saving…" : "Save and add photos"}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
