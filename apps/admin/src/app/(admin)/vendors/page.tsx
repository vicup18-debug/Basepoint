"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, TextField } from "@sidi/ui";
import { api } from "@/lib/api";
import { ago } from "@/lib/format";
import { SHOP_STATUS, type VendorStatus } from "@/lib/marketplace";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ChipTabs, ErrorNote, Loading, Modal, PageHeader, StatusBadge } from "@/components/ui";
import table from "@/components/table.module.css";
import styles from "./vendors.module.css";

type Tab = VendorStatus | "all";
const TABS: { value: Tab; label: string }[] = [
  { value: "under_review", label: "In review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Needs changes" },
  { value: "suspended", label: "Suspended" },
  { value: "applied", label: "Setting up" },
  { value: "all", label: "All" },
];
/** "Vendors": shops that applied to sell, and the master switch that opens the marketplace. */
export default function VendorsPage() {
  const { isMain } = useAdmin();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("under_review");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const { data, error, loading } = useLoad(
    () => api.vendors({ status: tab === "all" ? null : tab, q: search || null }),
    `${tab}|${search}|${isMain}`,
  );

  if (!isMain) return <ErrorNote>Only the main admin can manage vendors.</ErrorNote>;
  const rows = data?.items ?? [];

  return (
    <>
      <PageHeader
        title="Vendors"
        subtitle="Shops that applied to sell on Base Point. Review their documents, then approve them."
      />
      <MarketplaceSwitch />
      <MarketplaceRules />
      <Card flush>
        <div className={table.toolbar}>
          <ChipTabs label="Shop status" value={tab} options={TABS} onChange={setTab} />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(query.trim());
            }}
          >
            <input
              className={styles.search}
              type="search"
              placeholder="Search by shop or email"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search vendors"
            />
          </form>
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {!data ? (
          loading && <Loading />
        ) : (
          <table className={table.table}>
            <thead>
              <tr>
                <th>Shop</th>
                <th>Owner</th>
                <th>Location</th>
                <th style={{ width: 150 }}>Documents</th>
                <th style={{ width: 130 }}>Status</th>
                <th style={{ width: 110 }}>Applied</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr className={table.empty}>
                  <td colSpan={6}>{search || tab !== "all" ? "No shops match." : "No shops have applied yet."}</td>
                </tr>
              )}
              {rows.map((row) => (
                <tr key={row.id} className={styles.row} onClick={() => router.push(`/vendors/${row.id}`)}>
                  <td>
                    <span className={styles.shop}>
                      <strong>{row.name}</strong>
                      <span>{row.legalName ?? "No registered name yet"}</span>
                    </span>
                  </td>
                  <td>
                    <span className={styles.shop}>
                      <span>{row.owner?.fullName}</span>
                      <span>{row.owner?.email}</span>
                    </span>
                  </td>
                  <td>{[row.city, row.state].filter(Boolean).join(", ")}</td>
                  <td>
                    <span className={styles.docs}>
                      {row.documents.accepted} accepted
                      {row.documents.pending > 0 && (
                        <span className={styles.warn}>· {row.documents.pending} to check</span>
                      )}
                    </span>
                  </td>
                  <td>
                    <StatusBadge label={SHOP_STATUS[row.status].label} tone={SHOP_STATUS[row.status].tone} />
                  </td>
                  <td>{ago(row.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

/** Opens and closes the marketplace for shoppers. */
function MarketplaceSwitch() {
  const { data, error, setData } = useLoad(() => api.marketplace(), "marketplace");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const live = data?.live ?? false;

  const change = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setData(await api.setMarketplace(!live));
      setConfirming(false);
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "We couldn't change that. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Marketplace"
      aside={data && <StatusBadge label={live ? "Open to shoppers" : "Closed"} tone={live ? "success" : "neutral"} />}
    >
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className={styles.switch}>
        <div>
          <p>
            {live
              ? "Approved vendor products are visible to shoppers. Your own products are never affected by this switch."
              : "Approved vendor products are hidden from shoppers until you open the marketplace. Your own products stay on sale."}
          </p>
          {/* TODO: remove this warning once checkout sells vendor stock. */}
          {!live && (
            <p className={styles.caution}>
              Don't open it yet: checkout can't sell vendor products until multi-vendor checkout is built.
            </p>
          )}
        </div>
        <Button
          variant={live ? "secondary" : "brand"}
          size="medium"
          disabled={!data}
          onClick={() => setConfirming(true)}
        >
          {live ? "Close the marketplace" : "Open the marketplace"}
        </Button>
      </div>
      {confirming && (
        <Modal
          title={live ? "Close the marketplace?" : "Open the marketplace?"}
          description={
            live
              ? "Every vendor product disappears from the store straight away. Orders already placed aren't affected."
              : "Every approved vendor product becomes visible to shoppers straight away."
          }
          onClose={() => setConfirming(false)}
        >
          {problem && <ErrorNote>{problem}</ErrorNote>}
          <div className={styles.actions}>
            <Button variant="ghost" size="medium" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant={live ? "secondary" : "brand"} size="medium" disabled={busy} onClick={change}>
              {busy ? "Saving…" : live ? "Close it" : "Open it"}
            </Button>
          </div>
        </Modal>
      )}
    </Card>
  );
}

interface Rules {
  commission: string;
  deliveryFee: string;
  returnDays: string;
  minPayout: string;
  acceptHours: string;
  unpaidMinutes: string;
}
const toNaira = (kobo: number) => String(kobo / 100);
const toKobo = (naira: string) => Math.round(Number(naira) * 100);

/** The rules the marketplace runs by. Changes apply to new orders only. */
function MarketplaceRules() {
  const { data, error, setData } = useLoad(() => api.marketplace(), "marketplace-rules");
  const [form, setForm] = useState<Rules | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return null;
  const values: Rules = form ?? {
    commission: String(data.defaultCommissionBps / 100),
    deliveryFee: toNaira(data.deliveryFeeKobo),
    returnDays: String(data.returnWindowDays),
    minPayout: toNaira(data.minPayoutKobo),
    acceptHours: String(data.vendorAcceptHours),
    unpaidMinutes: String(data.unpaidExpiryMinutes),
  };
  const set = (key: keyof Rules) => (event: { target: { value: string } }) => {
    setSaved(false);
    setForm({ ...values, [key]: event.target.value });
  };

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const next = await api.updateMarketplace({
        defaultCommissionBps: Math.round(Number(values.commission) * 100),
        deliveryFeeKobo: toKobo(values.deliveryFee),
        returnWindowDays: Number(values.returnDays),
        minPayoutKobo: toKobo(values.minPayout),
        vendorAcceptHours: Number(values.acceptHours),
        unpaidExpiryMinutes: Number(values.unpaidMinutes),
      });
      setData(next);
      setForm(null);
      setSaved(true);
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "We couldn't save that. Check the numbers and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Marketplace rules" aside={saved ? <span className={styles.warn}>Saved</span> : undefined}>
      <div className={styles.rules}>
        <TextField
          label="Commission (%)"
          helper="Taken from each sale, unless a category rule says otherwise."
          inputMode="decimal"
          value={values.commission}
          onChange={set("commission")}
        />
        <TextField
          label="Delivery fee per shop (₦)"
          helper="Pays the dispatch company. One per shop's parcel."
          inputMode="decimal"
          value={values.deliveryFee}
          onChange={set("deliveryFee")}
        />
        <TextField
          label="Return window (days)"
          helper="Shops are paid after this many days from delivery."
          inputMode="numeric"
          value={values.returnDays}
          onChange={set("returnDays")}
        />
        <TextField
          label="Smallest payout (₦)"
          inputMode="decimal"
          value={values.minPayout}
          onChange={set("minPayout")}
        />
        <TextField
          label="Shop must accept within (hours)"
          inputMode="numeric"
          value={values.acceptHours}
          onChange={set("acceptHours")}
        />
        <TextField
          label="Unpaid orders expire after (minutes)"
          inputMode="numeric"
          value={values.unpaidMinutes}
          onChange={set("unpaidMinutes")}
        />
      </div>
      {problem && <ErrorNote>{problem}</ErrorNote>}
      <div className={styles.actions}>
        <Button variant="brand" size="medium" disabled={busy || form === null} onClick={save}>
          {busy ? "Saving…" : "Save rules"}
        </Button>
      </div>
    </Card>
  );
}
