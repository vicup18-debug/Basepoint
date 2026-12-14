"use client";

import { useRef, useState, type FormEvent } from "react";
import { Badge, Button, SelectField, TextField, type BadgeTone } from "@sidi/ui";
import { api, type DocumentDto, type DocumentKind } from "@/lib/api";
import { useVendor } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, Notice, PageHeader, TextArea } from "@/components/ui";
import styles from "./setup.module.css";

const DOCUMENTS: { kind: DocumentKind; label: string; required: boolean; help: string }[] = [
  {
    kind: "cac_certificate",
    label: "CAC registration certificate",
    required: true,
    help: "A clear PDF, JPG or PNG, up to 5MB.",
  },
  {
    kind: "director_id",
    label: "Director's ID",
    required: true,
    help: "National ID, driver's licence or international passport.",
  },
  {
    kind: "proof_of_address",
    label: "Proof of address",
    required: false,
    help: "A recent utility bill or bank statement.",
  },
];
const DOC_TONE: Record<DocumentDto["status"], { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting for review", tone: "warning" },
  accepted: { label: "Accepted", tone: "success" },
  rejected: { label: "Rejected", tone: "error" },
};

/** A button that opens the file picker and hands back the chosen file. */
function FilePick({
  label,
  accept,
  disabled,
  onFile,
}: {
  label: string;
  accept: string;
  disabled?: boolean;
  onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
      <Button variant="secondary" size="medium" disabled={disabled} onClick={() => input.current?.click()}>
        {label}
      </Button>
    </>
  );
}

/** "Shop setup": business details, documents and the payout account, then "Submit for review". */
export default function SetupPage() {
  const { session, refresh, readOnly, isOwner } = useVendor();
  const { vendor, onboarding } = session;
  const locked = readOnly;

  return (
    <>
      <PageHeader title="Shop setup" subtitle="What we need to approve your shop and pay you." />
      {vendor.status === "under_review" && (
        <Notice tone="warning" title="Submitted: we're reviewing your shop">
          You can still change details or add documents while we look.
        </Notice>
      )}
      {vendor.status === "rejected" && (
        <Notice tone="error" title="Your application needs changes">
          {vendor.statusReason}
        </Notice>
      )}
      <ProfileCard locked={locked} />
      <DocumentsCard locked={locked} />
      <PayoutCard locked={locked || !isOwner} ownerOnly={!isOwner} />
      {(vendor.status === "applied" || vendor.status === "rejected") && (
        <SubmitCard
          missing={onboarding.missing}
          canSubmit={onboarding.canSubmit && isOwner}
          ownerOnly={!isOwner}
          onDone={refresh}
        />
      )}
    </>
  );
}

function ProfileCard({ locked }: { locked: boolean }) {
  const { session, refresh } = useVendor();
  const { vendor } = session;
  const [form, setForm] = useState({
    name: vendor.name,
    legalName: vendor.legalName ?? "",
    cacNumber: vendor.cacNumber ?? "",
    phone: vendor.phone,
    email: vendor.email ?? "",
    state: vendor.state ?? "",
    city: vendor.city ?? "",
    addressLine: vendor.addressLine ?? "",
    description: vendor.description ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => {
    setSaved(false);
    setForm((current) => ({ ...current, [key]: event.target.value }));
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    // Only fields with something in them are sent: an empty box means "leave as it is".
    const patch = Object.fromEntries(
      Object.entries(form)
        .map(([key, value]) => [key, value.trim()])
        .filter(([, value]) => value),
    );
    try {
      await api.updateProfile(patch);
      await refresh();
      setSaved(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't save that. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const uploadLogo = async (file: File) => {
    setError(null);
    try {
      await api.uploadLogo(file);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't upload that logo.");
    }
  };

  return (
    <Card
      title="Business details"
      description="Shoppers see your shop name and logo. We check the registered name and CAC number."
    >
      <form className={styles.form} onSubmit={save} noValidate>
        <div className={styles.logoRow}>
          {vendor.logoUrl ? (
            <img className={styles.logo} src={vendor.logoUrl} alt="" />
          ) : (
            <span className={styles.logoEmpty}>No logo</span>
          )}
          <FilePick
            label={vendor.logoUrl ? "Change logo" : "Add a logo"}
            accept="image/png,image/jpeg"
            disabled={locked}
            onFile={uploadLogo}
          />
        </div>
        <div className={styles.two}>
          <TextField label="Shop name" value={form.name} onChange={set("name")} disabled={locked} />
          <TextField
            label="Registered business name"
            value={form.legalName}
            onChange={set("legalName")}
            disabled={locked}
          />
        </div>
        <div className={styles.two}>
          <TextField
            label="CAC registration number"
            placeholder="RC1234567"
            value={form.cacNumber}
            onChange={set("cacNumber")}
            disabled={locked}
          />
          <TextField label="Business phone" type="tel" value={form.phone} onChange={set("phone")} disabled={locked} />
        </div>
        <TextField label="Business email" type="email" value={form.email} onChange={set("email")} disabled={locked} />
        <div className={styles.two}>
          <TextField label="State" value={form.state} onChange={set("state")} disabled={locked} />
          <TextField label="City" value={form.city} onChange={set("city")} disabled={locked} />
        </div>
        <TextField
          label="Pickup address"
          helper="Where the dispatch company collects your parcels."
          value={form.addressLine}
          onChange={set("addressLine")}
          disabled={locked}
        />
        <TextArea
          label="About your shop"
          helper="Up to 1,000 characters."
          value={form.description}
          onChange={set("description")}
          disabled={locked}
        />
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className={styles.actions}>
          <Button type="submit" variant="brand" size="medium" disabled={busy || locked}>
            {busy ? "Saving…" : "Save details"}
          </Button>
          {saved && <span className={styles.saved}>Saved</span>}
        </div>
      </form>
    </Card>
  );
}

function DocumentsCard({ locked }: { locked: boolean }) {
  const { session, refresh } = useVendor();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upload = async (kind: DocumentKind, file: File) => {
    setBusy(kind);
    setError(null);
    try {
      await api.uploadDocument(kind, file);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't upload that file.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card title="Documents" description="Only you and our review team can open these.">
      <ul className={styles.docs}>
        {DOCUMENTS.map(({ kind, label, required, help }) => {
          const doc = session.onboarding.documents.find((entry) => entry.kind === kind);
          return (
            <li key={kind} className={styles.doc}>
              <div className={styles.docText}>
                <strong>
                  {label}
                  {required && <span className={styles.req}> · required</span>}
                </strong>
                <span>{help}</span>
                {doc?.status === "rejected" && doc.note && <span className={styles.reject}>{doc.note}</span>}
              </div>
              <div className={styles.docActions}>
                {doc && <Badge tone={DOC_TONE[doc.status].tone}>{DOC_TONE[doc.status].label}</Badge>}
                {doc && (
                  <a className={styles.view} href={api.documentUrl(doc.id)} target="_blank" rel="noreferrer">
                    View
                  </a>
                )}
                <FilePick
                  label={busy === kind ? "Uploading…" : doc ? "Replace" : "Upload"}
                  accept="application/pdf,image/png,image/jpeg"
                  disabled={locked || busy !== null}
                  onFile={(file) => upload(kind, file)}
                />
              </div>
            </li>
          );
        })}
      </ul>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Card>
  );
}

function PayoutCard({ locked, ownerOnly }: { locked: boolean; ownerOnly: boolean }) {
  const { session, refresh } = useVendor();
  const { bankAccount, pendingBankAccount } = session.onboarding;
  const approved = session.vendor.status === "approved";
  const [editing, setEditing] = useState(false);
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [requested, setRequested] = useState(false);
  const banks = useLoad(
    () => (editing || !bankAccount ? api.banks() : Promise.resolve(null)),
    `banks-${editing}-${Boolean(bankAccount)}`,
  );
  const showForm = editing || !bankAccount;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!bankCode || !/^\d{10}$/.test(accountNumber)) {
      setError("Choose your bank and enter the 10-digit account number.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.setBank(bankCode, accountNumber);
      setRequested(result.pendingReview);
      setEditing(false);
      setAccountNumber("");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't check that account. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Payout account" description="Where we send your earnings. We check the account name with the bank.">
      {ownerOnly && <Notice tone="info" title="Only the shop owner can change the payout account." />}
      {bankAccount && (
        <p className={styles.bank}>
          <strong>{bankAccount.bankName}</strong> · {bankAccount.accountName} · ending {bankAccount.accountLast4}
        </p>
      )}
      {(pendingBankAccount || requested) && (
        <Notice tone="warning" title="New account waiting for approval">
          {pendingBankAccount ? `${pendingBankAccount.bankName}, ending ${pendingBankAccount.accountLast4}. ` : ""}
          Payouts keep going to your current account until our team approves the change.
        </Notice>
      )}
      {showForm ? (
        <form className={styles.form} onSubmit={save} noValidate>
          {banks.loading && !banks.data ? (
            <Loading label="Loading banks…" />
          ) : (
            <SelectField
              label="Bank"
              placeholder="Choose your bank"
              value={bankCode}
              onChange={(event) => setBankCode(event.target.value)}
              options={(banks.data?.banks ?? []).map((bank) => ({ value: bank.code, label: bank.name }))}
              disabled={locked}
            />
          )}
          <TextField
            label="Account number"
            inputMode="numeric"
            maxLength={10}
            placeholder="10 digits"
            value={accountNumber}
            onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, ""))}
            disabled={locked}
          />
          {banks.error && <ErrorNote>{banks.error}</ErrorNote>}
          {error && <ErrorNote>{error}</ErrorNote>}
          <div className={styles.actions}>
            <Button type="submit" variant="brand" size="medium" disabled={busy || locked}>
              {busy ? "Checking…" : "Verify and save"}
            </Button>
            {bankAccount && (
              <Button variant="ghost" size="medium" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
          </div>
          {approved && bankAccount && (
            <p className={styles.fine}>
              Because your shop is approved, a new account needs our team's approval before it is used.
            </p>
          )}
        </form>
      ) : (
        <Button variant="secondary" size="medium" disabled={locked} onClick={() => setEditing(true)}>
          Change account
        </Button>
      )}
    </Card>
  );
}

function SubmitCard({
  missing,
  canSubmit,
  ownerOnly,
  onDone,
}: {
  missing: string[];
  canSubmit: boolean;
  ownerOnly: boolean;
  onDone: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.submit();
      await onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't submit that. Try again.");
      setBusy(false);
    }
  };
  return (
    <Card title="Submit for review" description="Our team usually replies within two working days.">
      {missing.length > 0 && <p className={styles.fine}>Still to do: {missing.join(", ")}.</p>}
      {ownerOnly && <p className={styles.fine}>Only the shop owner can submit the application.</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
      <Button variant="brand" disabled={!canSubmit || busy} onClick={submit}>
        {busy ? "Submitting…" : "Submit my shop"}
      </Button>
    </Card>
  );
}
