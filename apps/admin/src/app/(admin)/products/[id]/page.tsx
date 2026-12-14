"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import type { AdminProductDetailDto, ProductUpdateInput } from "@sidi/shared";
import { Badge, Button, Checkbox, Chip, SelectField, TextField, cx } from "@sidi/ui";
import { api, STORE_URL } from "@/lib/api";
import { subsOf } from "@/lib/categories";
import { formatNaira } from "@/lib/format";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, Modal, PageHeader, ToggleRow } from "@/components/ui";
import styles from "./edit.module.css";

const RETURNS = [
  { value: "24", label: "24 hours" },
  { value: "72", label: "3 days" },
  { value: "168", label: "7 days" },
  { value: "336", label: "14 days" },
  { value: "720", label: "30 days" },
  { value: "", label: "No returns" },
];

type Form = {
  name: string;
  topCategoryId: string;
  categoryId: string;
  description: string;
  specs: { name: string; value: string }[];
  options: { label: string; values: string[] } | null;
  onWebsite: boolean;
  allowPayOnDelivery: boolean;
  soldByWeight: boolean;
  returnWindowHours: number | null;
  featureDeals: boolean;
  featurePopular: boolean;
  photoOrder: string[];
};

function toForm(p: AdminProductDetailDto): Form {
  return {
    name: p.name,
    topCategoryId: p.topCategoryId,
    categoryId: p.categoryId,
    description: p.description ?? "",
    specs: p.specs.length ? p.specs : [{ name: "", value: "" }],
    options: p.options,
    onWebsite: p.onWebsite,
    allowPayOnDelivery: p.allowPayOnDelivery,
    soldByWeight: p.soldByWeight,
    returnWindowHours: p.returnWindowHours,
    featureDeals: p.featureDeals,
    featurePopular: p.featurePopular,
    photoOrder: p.photos.map((photo) => photo.id),
  };
}

/** "Admin: Edit product" */
export default function EditProductPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { isMain } = useAdmin();
  const { data: product, error: loadError, setData } = useLoad(() => api.product(id), id);
  const { data: categories } = useLoad(() => api.categories(), "categories");
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (product && !form) setForm(toForm(product));
  }, [product, form]);

  const original = useMemo(() => (product ? toForm(product) : null), [product]);
  const changes = useMemo(() => {
    if (!form || !original) return {} as ProductUpdateInput;
    const diff: ProductUpdateInput = {};
    if (form.name.trim() !== original.name) diff.name = form.name.trim();
    if (form.categoryId !== original.categoryId) diff.categoryId = form.categoryId;
    if (form.description.trim() !== (original.description ?? "")) diff.description = form.description.trim() || null;
    const specs = form.specs
      .filter((line) => line.name.trim() && line.value.trim())
      .map((l) => ({ name: l.name.trim(), value: l.value.trim() }));
    if (JSON.stringify(specs) !== JSON.stringify(original.specs.filter((l) => l.name && l.value))) diff.specs = specs;
    if (JSON.stringify(form.options) !== JSON.stringify(original.options)) diff.options = form.options;
    for (const key of ["onWebsite", "allowPayOnDelivery", "soldByWeight", "featureDeals", "featurePopular"] as const) {
      if (form[key] !== original[key]) diff[key] = form[key];
    }
    if (form.returnWindowHours !== original.returnWindowHours) diff.returnWindowHours = form.returnWindowHours;
    if (form.photoOrder.join() !== original.photoOrder.join()) diff.photoOrder = form.photoOrder;
    return diff;
  }, [form, original]);
  const dirty = Object.keys(changes).length > 0;

  if (loadError) return <ErrorNote>{loadError}</ErrorNote>;
  if (!product || !form) return <Loading />;

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setSaved(null);
    setForm((current) => (current ? { ...current, [key]: value } : current));
  };
  const tops = categories ?? [];
  const subs = subsOf(tops.find((top) => top.id === form.topCategoryId));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await api.updateProduct(product.id, changes);
      setData(next);
      setForm(toForm(next));
      setSaved("Saved. Shoppers see the changes straight away.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't save the product.");
    } finally {
      setBusy(false);
    }
  };

  const photosChanged = (next: AdminProductDetailDto) => {
    setData(next);
    setForm((current) => (current ? { ...current, photoOrder: next.photos.map((photo) => photo.id) } : current));
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Products", href: "/products" }, { label: product.name }]}
        title="Edit product"
        subtitle={`SKU ${product.sku}${product.lastEdited ? `  ·  Last edited by ${product.lastEdited}` : ""}`}
        actions={
          <>
            <a href={`${STORE_URL}/p/${product.slug}`} target="_blank" rel="noreferrer" className={styles.preview}>
              Preview
            </a>
            <Button
              variant="secondary"
              size="medium"
              disabled={!dirty || busy}
              onClick={() => original && setForm(original)}
            >
              Discard
            </Button>
            <Button variant="brand" size="medium" disabled={!dirty || busy} onClick={save}>
              {busy ? "Saving…" : "Save changes"}
            </Button>
          </>
        }
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {saved && (
        <p className={styles.saved} role="status">
          {saved}
        </p>
      )}
      <div className={styles.columns}>
        <div className={styles.left}>
          <Card>
            <Head title="Details" detail="Shown on the product page." />
            <TextField
              label="Product name"
              value={form.name}
              onChange={(event) => set("name", event.target.value)}
              helper={
                product.syncedName ? `Synced name: "${product.syncedName}". Edit how it reads to shoppers.` : undefined
              }
            />
            <div className={styles.row}>
              <SelectField
                label="Category"
                value={form.topCategoryId}
                disabled={!isMain}
                onChange={(event) => {
                  const top = tops.find((t) => t.id === event.target.value);
                  setForm((current) =>
                    current
                      ? {
                          ...current,
                          topCategoryId: event.target.value,
                          categoryId: subsOf(top)[0]?.id ?? event.target.value,
                        }
                      : current,
                  );
                }}
                options={tops.map((top) => ({ value: top.id, label: top.name }))}
              />
              <SelectField
                label="Sub-category"
                value={form.categoryId}
                disabled={!isMain}
                onChange={(event) => set("categoryId", event.target.value)}
                options={
                  subs.length
                    ? subs.map((sub) => ({ value: sub.id, label: sub.name }))
                    : [{ value: form.categoryId, label: "None" }]
                }
              />
            </div>
            <label className={styles.field}>
              <span>Description</span>
              <textarea
                rows={4}
                value={form.description}
                onChange={(event) => set("description", event.target.value)}
                placeholder="What it is, what it's for, and anything a shopper should know."
              />
            </label>
          </Card>

          <Photos
            product={product}
            order={form.photoOrder}
            onOrder={(order) => set("photoOrder", order)}
            onChange={photosChanged}
            onError={setError}
          />

          <Options value={form.options} onChange={(value) => set("options", value)} />

          <Card>
            <Head
              title="Specifications"
              detail="Key features and what is in the box."
              action={
                <Button
                  variant="tonal"
                  size="medium"
                  icon={<Plus aria-hidden strokeWidth={2} />}
                  onClick={() => set("specs", [...form.specs, { name: "", value: "" }])}
                >
                  Add line
                </Button>
              }
            />
            <div className={styles.specLabels}>
              <span>Name</span>
              <span>Value</span>
            </div>
            {form.specs.map((line, index) => (
              <div key={index} className={styles.spec}>
                <input
                  aria-label={`Specification ${index + 1} name`}
                  value={line.name}
                  placeholder="Power"
                  onChange={(event) =>
                    set(
                      "specs",
                      form.specs.map((l, i) => (i === index ? { ...l, name: event.target.value } : l)),
                    )
                  }
                />
                <input
                  aria-label={`Specification ${index + 1} value`}
                  value={line.value}
                  placeholder="50W"
                  onChange={(event) =>
                    set(
                      "specs",
                      form.specs.map((l, i) => (i === index ? { ...l, value: event.target.value } : l)),
                    )
                  }
                />
                <button
                  type="button"
                  className={styles.removeLine}
                  aria-label={`Remove ${line.name || "line"}`}
                  onClick={() =>
                    set(
                      "specs",
                      form.specs.filter((_, i) => i !== index),
                    )
                  }
                >
                  <X aria-hidden strokeWidth={2} />
                </button>
              </div>
            ))}
            <p className={styles.fine}>
              Name a line &ldquo;In the box&rdquo; (or &ldquo;In the pack&rdquo;) and list what comes with it, separated
              by commas.
            </p>
          </Card>
        </div>

        <div className={styles.right}>
          <Card>
            <Head
              title="Price and stock"
              detail="From your stock system. Change these there."
              action={
                <Badge tone={product.synced ? "brand" : "neutral"}>
                  {product.synced ? "Synced" : "Not synced yet"}
                </Badge>
              }
            />
            <div className={styles.row}>
              <TextField label="Price" value={formatNaira(product.price)} disabled readOnly />
              <TextField
                label="Sale price"
                value={product.salePrice ? formatNaira(product.salePrice) : "–"}
                disabled
                readOnly
              />
            </div>
            <ul className={styles.stock}>
              {product.stock.map((row) => (
                <li key={row.branch}>
                  <span>{row.branch.endsWith("branch") ? row.branch : `${row.branch} branch`}</span>
                  <strong className={row.quantity <= 0 ? styles.out : undefined}>
                    {row.quantity <= 0 ? "Out of stock" : row.quantity}
                  </strong>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Selling options">
            {!isMain && <p className={styles.fine}>Only the main admin can change these.</p>}
            <ToggleRow
              boxed={false}
              disabled={!isMain}
              title="Show on website"
              detail="Turn off to hide it without deleting."
              checked={form.onWebsite}
              onChange={(value) => set("onWebsite", value)}
            />
            <ToggleRow
              boxed={false}
              disabled={!isMain}
              title="Allow pay on delivery or at pickup"
              detail='Shows "Pay on delivery available" on the product.'
              checked={form.allowPayOnDelivery}
              onChange={(value) => set("allowPayOnDelivery", value)}
            />
            <ToggleRow
              boxed={false}
              disabled={!isMain}
              title="Sold by weight"
              detail="Price per kg, final price set at packing."
              checked={form.soldByWeight}
              onChange={(value) => set("soldByWeight", value)}
            />
            <SelectField
              label="Return window"
              disabled={!isMain}
              value={form.returnWindowHours === null ? "" : String(form.returnWindowHours)}
              onChange={(event) => set("returnWindowHours", event.target.value ? Number(event.target.value) : null)}
              options={
                RETURNS.some((r) => r.value === String(form.returnWindowHours ?? ""))
                  ? RETURNS
                  : [...RETURNS, { value: String(form.returnWindowHours), label: `${form.returnWindowHours} hours` }]
              }
            />
            <div className={styles.feature}>
              <span className={styles.label}>Feature on Home</span>
              <Checkbox
                label="Deals this week"
                disabled={!isMain}
                checked={form.featureDeals}
                onChange={(event) => set("featureDeals", event.target.checked)}
              />
              <Checkbox
                label="Popular this week"
                disabled={!isMain}
                checked={form.featurePopular}
                onChange={(event) => set("featurePopular", event.target.checked)}
              />
            </div>
          </Card>
          {isMain && (
            <button type="button" className={styles.delete} onClick={() => setDeleting(true)}>
              Delete product
            </button>
          )}
        </div>
      </div>
      {deleting && (
        <Modal
          title={`Delete ${product.name}?`}
          description="It disappears from the shop and from these lists. Past orders keep it. If the stock system still sends this SKU, it stays hidden."
          onClose={() => setDeleting(false)}
        >
          <div className={styles.actions}>
            <Button variant="secondary" onClick={() => setDeleting(false)}>
              Keep it
            </Button>
            <Button
              variant="brand"
              onClick={async () => {
                await api.archiveProduct(product.id).catch(() => undefined);
                router.replace("/products");
              }}
            >
              Delete product
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

function Head({ title, detail, action }: { title: string; detail?: string; action?: React.ReactNode }) {
  return (
    <div className={styles.head}>
      <div>
        <h2>{title}</h2>
        {detail && <p>{detail}</p>}
      </div>
      {action}
    </div>
  );
}

function Photos({
  product,
  order,
  onOrder,
  onChange,
  onError,
}: {
  product: AdminProductDetailDto;
  order: string[];
  onOrder: (order: string[]) => void;
  onChange: (next: AdminProductDetailDto) => void;
  onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const photos = order
    .map((id) => product.photos.find((photo) => photo.id === id))
    .filter(Boolean) as AdminProductDetailDto["photos"];

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    try {
      let next = product;
      for (const file of Array.from(files)) next = await api.uploadPhoto(product.id, file);
      onChange(next);
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "We couldn't upload that photo.");
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  };
  const drop = (target: string) => {
    if (!dragging || dragging === target) return;
    const next = order.filter((id) => id !== dragging);
    next.splice(next.indexOf(target), 0, dragging);
    onOrder(next);
    setDragging(null);
  };

  return (
    <Card>
      <Head title="Photos" detail="The first photo is the main one. Drag to reorder." />
      <div className={styles.photos}>
        {photos.map((photo, index) => (
          <div
            key={photo.id}
            className={cx(styles.photo, index === 0 && styles.main, dragging === photo.id && styles.dragging)}
            draggable
            onDragStart={() => setDragging(photo.id)}
            onDragEnd={() => setDragging(null)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => drop(photo.id)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- uploaded photos come from the API host */}
            <img src={photo.url} alt="" />
            {index === 0 && <span className={styles.mainTag}>Main</span>}
            <button
              type="button"
              className={styles.removePhoto}
              aria-label="Remove photo"
              onClick={async () => {
                try {
                  onChange(await api.deletePhoto(product.id, photo.id));
                } catch (caught) {
                  onError(caught instanceof Error ? caught.message : "We couldn't remove that photo.");
                }
              }}
            >
              <X aria-hidden strokeWidth={2} />
            </button>
          </div>
        ))}
        <button type="button" className={styles.addPhoto} onClick={() => input.current?.click()} disabled={uploading}>
          <Plus aria-hidden strokeWidth={2} />
          {uploading ? "Uploading…" : "Add photo"}
        </button>
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(event) => void upload(event.target.files)}
        />
      </div>
    </Card>
  );
}

function Options({
  value,
  onChange,
}: {
  value: { label: string; values: string[] } | null;
  onChange: (value: { label: string; values: string[] } | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(value?.label ?? "");
  const [values, setValues] = useState(value?.values.join(", ") ?? "");
  const open = () => {
    setLabel(value?.label ?? "");
    setValues(value?.values.join(", ") ?? "");
    setEditing(true);
  };
  return (
    <Card>
      <Head
        title="Options"
        detail="For choices like colour or pack size. Each option can have its own stock code."
        action={
          !value && !editing ? (
            <Button variant="tonal" size="medium" icon={<Plus aria-hidden strokeWidth={2} />} onClick={open}>
              Add option
            </Button>
          ) : undefined
        }
      />
      {value && !editing && (
        <div className={styles.option}>
          <div className={styles.optionName}>
            <strong>{value.label}</strong>
            <span>{value.values.length} values</span>
          </div>
          <div className={styles.optionValues}>
            {value.values.map((v) => (
              <Chip key={v} tabIndex={-1}>
                {v}
              </Chip>
            ))}
          </div>
          <button type="button" className={styles.textLink} onClick={open}>
            Edit
          </button>
        </div>
      )}
      {editing && (
        <div className={styles.optionEdit}>
          <div className={styles.row}>
            <TextField
              label="Option name"
              placeholder="Light colour"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
            <TextField
              label="Values, in stock-code order"
              placeholder="Warm white, Cool white"
              value={values}
              onChange={(event) => setValues(event.target.value)}
            />
          </div>
          <p className={styles.fine}>Values match the stock system&rsquo;s codes for this product, in order.</p>
          <div className={styles.actions}>
            {value && (
              <Button
                variant="ghost"
                size="medium"
                onClick={() => {
                  onChange(null);
                  setEditing(false);
                }}
              >
                Remove option
              </Button>
            )}
            <Button variant="secondary" size="medium" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              variant="tonal"
              size="medium"
              disabled={!label.trim() || !values.trim()}
              onClick={() => {
                onChange({
                  label: label.trim(),
                  values: values
                    .split(",")
                    .map((v) => v.trim())
                    .filter(Boolean),
                });
                setEditing(false);
              }}
            >
              Done
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
