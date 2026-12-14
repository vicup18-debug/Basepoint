"use client";

import { useEffect, useState } from "react";
import { describePromotion, type AdminBranchOption, type PromotionInput } from "@sidi/shared";
import { Button, Checkbox, Chip, Drawer, SelectField, TextField } from "@sidi/ui";
import { api } from "@/lib/api";
import { toKobo } from "@/lib/format";
import { useLoad } from "@/lib/useLoad";
import { ErrorNote, Overline, ToggleRow } from "@/components/ui";
import styles from "./promotions.module.css";

type DiscountType = PromotionInput["discountType"];

/** Lagos wall-clock "2026-10-10T06:00" → ISO instant. */
function lagosIso(local: string): string | null {
  if (!local) return null;
  return new Date(`${local}:00+01:00`).toISOString();
}

/** "Create promotion" drawer. */
export function PromotionDrawer({
  branches,
  onClose,
  onCreated,
}: {
  branches: AdminBranchOption[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [code, setCode] = useState("");
  const [type, setType] = useState<DiscountType>("percentage");
  const [value, setValue] = useState("10");
  const [minimum, setMinimum] = useState("");
  const [appliesTo, setAppliesTo] = useState<PromotionInput["appliesTo"]>("subtotal");
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [who, setWho] = useState<"everyone" | "first">("everyone");
  const [maxUses, setMaxUses] = useState("");
  const [perCustomer, setPerCustomer] = useState("1");
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [branchId, setBranchId] = useState("");
  const [showOnHome, setShowOnHome] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: categories } = useLoad(() => api.categories(), "categories");

  useEffect(() => {
    api
      .generateCode()
      .then((result) => setCode((current) => current || result.code))
      .catch(() => undefined);
  }, []);

  const input: PromotionInput = {
    code: code.trim().toUpperCase(),
    discountType: type,
    discountValue: type === "percentage" ? Number(value || 0) : type === "fixed_amount" ? toKobo(value) : 0,
    minOrderValue: toKobo(minimum),
    appliesTo: type === "free_delivery" ? "delivery_fee" : appliesTo,
    categoryIds: appliesTo === "categories" && type !== "free_delivery" ? categoryIds : null,
    firstOrderOnly: who === "first",
    maxUses: maxUses ? Number(maxUses) : null,
    usesPerCustomer: perCustomer ? Number(perCustomer) : null,
    startsAt: lagosIso(starts),
    expiresAt: lagosIso(ends),
    branchIds: branchId ? [branchId] : null,
    showOnHome,
  };
  const preview = input.code.length >= 3 ? describePromotion(input) : "Enter a code to see the sentence shoppers get.";
  const money = (v: string) => (v ? `₦${Number(v).toLocaleString("en-NG")}` : "");

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.createPromotion(input);
      onCreated();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't create the promotion.");
      setBusy(false);
    }
  };

  return (
    <Drawer
      title="Create promotion"
      width={520}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="brand" onClick={submit} disabled={busy}>
            {busy ? "Creating…" : "Create promotion"}
          </Button>
        </>
      }
    >
      <div className={styles.codeRow}>
        <TextField
          label="Promo code"
          value={code}
          maxLength={20}
          onChange={(event) => setCode(event.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase())}
          helper="Shoppers type this at checkout. Letters and numbers only."
        />
        <button
          type="button"
          className={styles.generate}
          onClick={() =>
            api
              .generateCode()
              .then((r) => setCode(r.code))
              .catch(() => undefined)
          }
        >
          Generate
        </button>
      </div>
      <div className={styles.group}>
        <span className={styles.label}>Discount type</span>
        <div className={styles.chips}>
          {(
            [
              ["percentage", "Percentage"],
              ["fixed_amount", "Fixed amount"],
              ["free_delivery", "Free delivery"],
            ] as const
          ).map(([v, label]) => (
            <Chip key={v} selected={type === v} onClick={() => setType(v)}>
              {label}
            </Chip>
          ))}
        </div>
      </div>
      <div className={styles.row}>
        {type !== "free_delivery" && (
          <TextField
            label={type === "percentage" ? "Discount (%)" : "Amount off"}
            inputMode="numeric"
            value={type === "percentage" ? value : money(value)}
            onChange={(event) => setValue(event.target.value.replace(/[^\d]/g, ""))}
          />
        )}
        <TextField
          label="Minimum order"
          inputMode="numeric"
          placeholder="No minimum"
          value={money(minimum)}
          onChange={(event) => setMinimum(event.target.value.replace(/[^\d]/g, ""))}
        />
      </div>
      <div className={styles.row}>
        {type !== "free_delivery" && (
          <SelectField
            label="Applies to"
            value={appliesTo}
            onChange={(event) => setAppliesTo(event.target.value as PromotionInput["appliesTo"])}
            options={[
              { value: "subtotal", label: "All products" },
              { value: "delivery_fee", label: "Delivery fee" },
              { value: "categories", label: "Selected categories" },
            ]}
          />
        )}
        <SelectField
          label="Who can use it"
          value={who}
          onChange={(event) => setWho(event.target.value as "everyone" | "first")}
          options={[
            { value: "everyone", label: "Everyone" },
            { value: "first", label: "First order only" },
          ]}
        />
      </div>
      {appliesTo === "categories" && type !== "free_delivery" && (
        <div className={styles.group}>
          <span className={styles.label}>Categories</span>
          <div className={styles.cats}>
            {(categories ?? []).map((category) => (
              <Checkbox
                key={category.id}
                label={category.name}
                checked={categoryIds.includes(category.id)}
                onChange={(event) =>
                  setCategoryIds((current) =>
                    event.target.checked ? [...current, category.id] : current.filter((id) => id !== category.id),
                  )
                }
              />
            ))}
          </div>
        </div>
      )}
      <div className={styles.row}>
        <TextField
          label="Total uses (optional)"
          inputMode="numeric"
          placeholder="No limit"
          value={maxUses}
          onChange={(event) => setMaxUses(event.target.value.replace(/\D/g, ""))}
        />
        <TextField
          label="Uses per customer"
          inputMode="numeric"
          placeholder="No limit"
          value={perCustomer}
          onChange={(event) => setPerCustomer(event.target.value.replace(/\D/g, ""))}
        />
      </div>
      <div className={styles.row}>
        <TextField
          label="Starts"
          type="datetime-local"
          value={starts}
          onChange={(event) => setStarts(event.target.value)}
        />
        <TextField label="Ends" type="datetime-local" value={ends} onChange={(event) => setEnds(event.target.value)} />
      </div>
      <SelectField
        label="Branches"
        value={branchId}
        onChange={(event) => setBranchId(event.target.value)}
        options={[
          { value: "", label: "All branches" },
          ...branches.map((b) => ({ value: b.id, label: `${b.name} only` })),
        ]}
      />
      <ToggleRow
        title={'Show in "Coupons for you" on Home'}
        detail="Off: code works only for people who already have it."
        checked={showOnHome}
        onChange={setShowOnHome}
      />
      <div className={styles.preview}>
        <Overline>Shoppers will see</Overline>
        <p>{preview}</p>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Drawer>
  );
}
