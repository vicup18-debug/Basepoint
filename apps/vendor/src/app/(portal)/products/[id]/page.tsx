"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { Badge, Button, SelectField, TextField } from "@sidi/ui";
import { api, type ProductDetailDto, type VariantDto } from "@/lib/api";
import { categoryOptions } from "@/lib/categories";
import { formatNaira, toKobo, toNaira } from "@/lib/format";
import { useVendor } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, Notice, PageHeader, ProductStatus, TextArea } from "@/components/ui";
import styles from "./edit.module.css";

const RETURNS = [
  { value: "", label: "No returns" },
  { value: "24", label: "24 hours" },
  { value: "168", label: "7 days" },
  { value: "336", label: "14 days" },
];

/** "Edit product": details, options and stock, photos, and sending it for review. */
export default function EditProductPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { session, readOnly } = useVendor();
  const loaded = useLoad(() => api.product(id), id);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = readOnly || session.vendor.status !== "approved";
  const product = loaded.data;

  /** Runs an action; the product it returns replaces what is on screen. */
  const act = async (run: () => Promise<ProductDetailDto>) => {
    setBusy(true);
    setError(null);
    try {
      loaded.setData(await run());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (loaded.error && !product) return <ErrorNote>{loaded.error}</ErrorNote>;
  if (!product) return <Loading />;

  const remove = async () => {
    if (!window.confirm("Delete this product? It will disappear from your shop. Past orders keep it.")) return;
    setBusy(true);
    try {
      await api.deleteProduct(id);
      router.replace("/products");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't delete that product.");
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={product.name}
        back={{ label: "Products", href: "/products" }}
        badge={<ProductStatus status={product.status} />}
        actions={
          <>
            {product.status === "approved" && (
              <Button
                variant="secondary"
                size="medium"
                disabled={busy || locked}
                onClick={() => act(() => api.setVisible(id, !product.isVisible))}
              >
                {product.isVisible ? "Hide from shop" : "Show in shop"}
              </Button>
            )}
            <Button variant="ghost" size="medium" disabled={busy || locked} onClick={remove}>
              Delete
            </Button>
          </>
        }
      />

      {product.status === "draft" && (
        <Notice
          tone="info"
          title="This is a draft"
          action={
            <Button
              variant="brand"
              size="medium"
              disabled={!product.canSubmit || busy || locked}
              onClick={() => act(() => api.submitProduct(id))}
            >
              Send for review
            </Button>
          }
        >
          {product.missing.length
            ? `Still needed: ${product.missing.join(", ")}.`
            : "Everything is in place. Send it to our team to approve."}
        </Notice>
      )}
      {product.status === "pending_review" && (
        <Notice tone="warning" title="Waiting for review">
          Our team is checking this product. It stays hidden until it's approved.
        </Notice>
      )}
      {product.status === "rejected" && (
        <Notice
          tone="error"
          title="This product needs changes"
          action={
            <Button
              variant="brand"
              size="medium"
              disabled={!product.canSubmit || busy || locked}
              onClick={() => act(() => api.submitProduct(id))}
            >
              Send again
            </Button>
          }
        >
          {product.rejectionReason}
          {product.missing.length ? ` Still needed: ${product.missing.join(", ")}.` : ""}
        </Notice>
      )}
      {product.status === "approved" && (
        <Notice
          tone={product.isLive ? "success" : "info"}
          title={product.isLive ? "On sale" : product.isVisible ? "Approved" : "Approved, hidden from your shop"}
        >
          {product.isLive
            ? "Shoppers can see and buy this product."
            : product.isVisible
              ? "Shoppers will see it as soon as the marketplace opens."
              : "Show it in your shop when you're ready."}
        </Notice>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}

      <DetailsCard
        product={product}
        locked={locked || busy}
        onSave={(patch) => act(() => api.updateProduct(id, patch))}
      />
      <OptionsCard product={product} locked={locked || busy} act={act} />
      <PhotosCard product={product} locked={locked || busy} act={act} />
    </>
  );
}

function DetailsCard({
  product,
  locked,
  onSave,
}: {
  product: ProductDetailDto;
  locked: boolean;
  onSave: (patch: Parameters<typeof api.updateProduct>[1]) => Promise<void>;
}) {
  const categories = useLoad(() => api.categories(), "categories");
  const [name, setName] = useState(product.name);
  const [categoryId, setCategoryId] = useState(product.categoryId);
  const [brand, setBrand] = useState(product.brand ?? "");
  const [description, setDescription] = useState(product.description ?? "");
  const [features, setFeatures] = useState(product.keyFeatures.join("\n"));
  const [returns, setReturns] = useState(product.returnWindowHours === null ? "" : String(product.returnWindowHours));

  const save = (event: FormEvent) => {
    event.preventDefault();
    void onSave({
      name: name.trim(),
      categoryId,
      brand: brand.trim() || null,
      description: description.trim() || null,
      keyFeatures: features
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
      returnWindowHours: returns === "" ? null : Number(returns),
    });
  };

  return (
    <Card
      title="Details"
      description={
        product.status === "approved"
          ? "Changing the name, category, brand, description or photos sends this product back to review and hides it until it's approved again."
          : undefined
      }
    >
      <form className={styles.stack} onSubmit={save} noValidate>
        <TextField
          label="Product name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          disabled={locked}
        />
        <SelectField
          label="Category"
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
          options={categoryOptions(categories.data?.categories ?? [])}
          disabled={locked}
        />
        <TextField label="Brand" value={brand} onChange={(event) => setBrand(event.target.value)} disabled={locked} />
        <TextArea
          label="Description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          disabled={locked}
        />
        <TextArea
          label="Key features"
          helper="One per line, up to 12."
          rows={3}
          value={features}
          onChange={(event) => setFeatures(event.target.value)}
          disabled={locked}
        />
        <SelectField
          label="Returns"
          value={returns}
          onChange={(event) => setReturns(event.target.value)}
          options={RETURNS}
          disabled={locked}
        />
        <div>
          <Button type="submit" variant="brand" size="medium" disabled={locked}>
            Save details
          </Button>
        </div>
      </form>
    </Card>
  );
}

function OptionsCard({
  product,
  locked,
  act,
}: {
  product: ProductDetailDto;
  locked: boolean;
  act: (run: () => Promise<ProductDetailDto>) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <Card
      title="Options and stock"
      description="Price and stock changes take effect straight away and don't need a new review."
      aside={
        <Button
          variant="secondary"
          size="medium"
          disabled={locked || product.variants.length >= 20}
          onClick={() => setAdding((open) => !open)}
        >
          {adding ? "Cancel" : "Add an option"}
        </Button>
      }
    >
      {adding && <NewOption productId={product.id} act={act} onDone={() => setAdding(false)} />}
      <ul className={styles.options}>
        {product.variants.map((variant) => (
          <OptionRow
            key={`${variant.id}-${variant.price}-${variant.stock}-${variant.isActive}`}
            productId={product.id}
            variant={variant}
            locked={locked}
            act={act}
          />
        ))}
      </ul>
    </Card>
  );
}

function OptionRow({
  productId,
  variant,
  locked,
  act,
}: {
  productId: string;
  variant: VariantDto;
  locked: boolean;
  act: (run: () => Promise<ProductDetailDto>) => Promise<void>;
}) {
  const [price, setPrice] = useState(toNaira(variant.price));
  const [compare, setCompare] = useState(variant.compareAtPrice ? toNaira(variant.compareAtPrice) : "");
  const [stock, setStock] = useState(String(variant.stock));
  const dirty =
    toKobo(price) !== variant.price ||
    (compare ? toKobo(compare) : null) !== variant.compareAtPrice ||
    Number(stock) !== variant.stock;

  const save = () =>
    act(async () => {
      let latest: ProductDetailDto | null = null;
      if (toKobo(price) !== variant.price || (compare ? toKobo(compare) : null) !== variant.compareAtPrice) {
        latest = await api.updateVariant(productId, variant.id, {
          price: toKobo(price),
          compareAtPrice: compare ? toKobo(compare) : null,
        });
      }
      if (Number(stock) !== variant.stock)
        latest = await api.setStock(productId, variant.id, Math.max(0, Math.floor(Number(stock) || 0)));
      return latest ?? api.product(productId);
    });

  return (
    <li className={styles.option}>
      <div className={styles.optionName}>
        <strong>{variant.variantName}</strong>
        <span>
          {variant.sku} · {formatNaira(variant.price)}
        </span>
        <span className={styles.badges}>
          {variant.isDefault && <Badge tone="brand">Default</Badge>}
          {!variant.isActive && <Badge tone="neutral">Off sale</Badge>}
        </span>
      </div>
      <TextField
        label="Price (₦)"
        inputMode="decimal"
        value={price}
        onChange={(event) => setPrice(event.target.value)}
        disabled={locked}
      />
      <TextField
        label="Was (₦)"
        inputMode="decimal"
        value={compare}
        onChange={(event) => setCompare(event.target.value)}
        disabled={locked}
      />
      <TextField
        label="In stock"
        inputMode="numeric"
        value={stock}
        onChange={(event) => setStock(event.target.value.replace(/\D/g, ""))}
        disabled={locked}
      />
      <div className={styles.optionActions}>
        <Button variant="brand" size="medium" disabled={locked || !dirty} onClick={save}>
          Save
        </Button>
        <Button
          variant="ghost"
          size="medium"
          disabled={locked}
          onClick={() => act(() => api.updateVariant(productId, variant.id, { isActive: !variant.isActive }))}
        >
          {variant.isActive ? "Take off sale" : "Put on sale"}
        </Button>
        {!variant.isDefault && variant.isActive && (
          <Button
            variant="ghost"
            size="medium"
            disabled={locked}
            onClick={() => act(() => api.updateVariant(productId, variant.id, { isDefault: true }))}
          >
            Make default
          </Button>
        )}
      </div>
    </li>
  );
}

function NewOption({
  productId,
  act,
  onDone,
}: {
  productId: string;
  act: (run: () => Promise<ProductDetailDto>) => Promise<void>;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("0");
  const [problem, setProblem] = useState<string | null>(null);

  const add = async () => {
    if (!name.trim() || toKobo(price) <= 0) {
      setProblem("Give the option a name and a price.");
      return;
    }
    setProblem(null);
    await act(() =>
      api.addVariant(productId, {
        variantName: name.trim(),
        price: toKobo(price),
        stock: Math.max(0, Math.floor(Number(stock) || 0)),
      }),
    );
    onDone();
  };

  return (
    <div className={styles.newOption}>
      <TextField label="Option" placeholder="12 yards" value={name} onChange={(event) => setName(event.target.value)} />
      <TextField
        label="Price (₦)"
        inputMode="decimal"
        value={price}
        onChange={(event) => setPrice(event.target.value)}
      />
      <TextField
        label="In stock"
        inputMode="numeric"
        value={stock}
        onChange={(event) => setStock(event.target.value.replace(/\D/g, ""))}
      />
      <Button variant="brand" size="medium" onClick={add}>
        Add option
      </Button>
      {problem && <ErrorNote>{problem}</ErrorNote>}
    </div>
  );
}

function PhotosCard({
  product,
  locked,
  act,
}: {
  product: ProductDetailDto;
  locked: boolean;
  act: (run: () => Promise<ProductDetailDto>) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <Card
      title="Photos"
      description="Up to 8. The first is the one shoppers see in lists."
      aside={
        <>
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void act(() => api.addPhoto(product.id, file));
            }}
          />
          <Button
            variant="secondary"
            size="medium"
            disabled={locked || product.photos.length >= 8 || !mounted}
            onClick={() => input.current?.click()}
          >
            Add a photo
          </Button>
        </>
      }
    >
      {product.photos.length === 0 ? (
        <p className={styles.empty}>No photos yet. Add at least one before you send this product for review.</p>
      ) : (
        <ul className={styles.photos}>
          {product.photos.map((photo) => (
            <li key={photo.id}>
              {photo.url && <img src={photo.url} alt="" />}
              <Button
                variant="ghost"
                size="medium"
                disabled={locked}
                onClick={() => act(() => api.removePhoto(product.id, photo.id))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
