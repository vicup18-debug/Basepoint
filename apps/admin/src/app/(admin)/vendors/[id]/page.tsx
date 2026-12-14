"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { Button } from "@sidi/ui";
import { api } from "@/lib/api";
import { ago, formatNaira, formatPhone, longDate } from "@/lib/format";
import { PAYOUT_STATUS, SHOP_STATUS, type VendorBank, type VendorDocument } from "@/lib/marketplace";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { ReasonModal } from "@/components/ReasonModal";
import { Card, ErrorNote, Loading, PageHeader, StatusBadge } from "@/components/ui";
import detail from "./detail.module.css";

type Asking = { kind: "reject" } | { kind: "suspend" } | { kind: "document"; doc: VendorDocument };

const DOC_STATUS = {
  pending: { label: "To check", tone: "warning" },
  accepted: { label: "Accepted", tone: "success" },
  rejected: { label: "Rejected", tone: "error" },
} as const;

/** One shop: its details, documents and payout account, and the decisions staff can make. */
export default function VendorDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isMain } = useAdmin();
  const { data, error, reload } = useLoad(() => api.vendor(id), id);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!isMain) return <ErrorNote>Only the main admin can manage vendors.</ErrorNote>;
  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading />;

  const { vendor, owner, documents, bankAccount, pendingBankAccount, approvalBlockers } = data;
  const status = SHOP_STATUS[vendor.status];

  /** Runs one decision, then reloads so the page shows what the server now says. */
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await action();
      setAsking(null);
      await reload();
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Vendors", href: "/vendors" }, { label: vendor.name }]}
        title={vendor.name}
        badge={<StatusBadge label={status.label} tone={status.tone} />}
        subtitle={vendor.legalName ?? "No registered name yet"}
        actions={
          <>
            {vendor.status === "under_review" && (
              <>
                <Button variant="secondary" size="medium" disabled={busy} onClick={() => setAsking({ kind: "reject" })}>
                  Send back
                </Button>
                <Button
                  variant="brand"
                  size="medium"
                  disabled={busy || approvalBlockers.length > 0}
                  onClick={() => run(() => api.approveVendor(id))}
                >
                  Approve shop
                </Button>
              </>
            )}
            {vendor.status === "approved" && (
              <Button variant="secondary" size="medium" disabled={busy} onClick={() => setAsking({ kind: "suspend" })}>
                Suspend shop
              </Button>
            )}
            {vendor.status === "suspended" && (
              <Button variant="brand" size="medium" disabled={busy} onClick={() => run(() => api.reinstateVendor(id))}>
                Reinstate shop
              </Button>
            )}
          </>
        }
      />
      {problem && !asking && <ErrorNote>{problem}</ErrorNote>}
      {vendor.statusReason && (vendor.status === "rejected" || vendor.status === "suspended") && (
        <ErrorNote>
          {vendor.status === "rejected" ? "Sent back: " : "Suspended: "}
          {vendor.statusReason}
        </ErrorNote>
      )}

      {vendor.status === "under_review" && (
        <Card title="Before you can approve">
          {approvalBlockers.length === 0 ? (
            <p>Everything checks out. You can approve this shop.</p>
          ) : (
            <ul className={detail.blockers}>
              {approvalBlockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Card title="Business">
        <dl className={detail.facts}>
          <Fact label="Owner" value={owner ? `${owner.fullName}${owner.email ? ` · ${owner.email}` : ""}` : null} />
          <Fact label="Phone" value={formatPhone(vendor.phone)} />
          <Fact label="Business email" value={vendor.email} />
          <Fact label="CAC number" value={vendor.cacNumber} />
          <Fact label="Location" value={[vendor.city, vendor.state].filter(Boolean).join(", ") || null} />
          <Fact label="Pickup address" value={vendor.addressLine} />
          <Fact label="Applied" value={longDate(new Date(vendor.createdAt))} />
          <Fact label="About" value={vendor.description} wide />
        </dl>
      </Card>

      <Card title="Documents" aside={<span className={detail.hint}>Only the main admin can open these.</span>}>
        {documents.length === 0 ? (
          <p>No documents uploaded yet.</p>
        ) : (
          <ul className={detail.docs}>
            {documents.map((doc) => (
              <li key={doc.id} className={detail.doc}>
                <div className={detail.docText}>
                  <strong>{doc.label}</strong>
                  {doc.note && <span className={detail.note}>{doc.note}</span>}
                </div>
                <StatusBadge label={DOC_STATUS[doc.status].label} tone={DOC_STATUS[doc.status].tone} />
                <a
                  className={detail.link}
                  href={api.vendorDocumentUrl(vendor.id, doc.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open
                </a>
                {(vendor.status === "under_review" || vendor.status === "approved") && (
                  <span className={detail.docActions}>
                    <Button
                      variant="secondary"
                      size="medium"
                      disabled={busy || doc.status === "accepted"}
                      onClick={() => run(() => api.reviewVendorDocument(vendor.id, doc.id, "accepted"))}
                    >
                      Accept
                    </Button>
                    <Button
                      variant="ghost"
                      size="medium"
                      disabled={busy || doc.status === "rejected"}
                      onClick={() => setAsking({ kind: "document", doc })}
                    >
                      Reject
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Payout account">
        {bankAccount ? <Bank bank={bankAccount} owner={owner?.fullName} /> : <p>No payout account yet.</p>}
        {pendingBankAccount && (
          <div className={detail.pending}>
            <strong>Change requested</strong>
            <Bank bank={pendingBankAccount} owner={owner?.fullName} />
            <p>
              Check that the account name matches the business, then switch payouts to it. The owner is emailed when you
              do.
            </p>
            <Button
              variant="brand"
              size="medium"
              disabled={busy || vendor.status === "suspended"}
              onClick={() => run(() => api.activateVendorBank(vendor.id, pendingBankAccount.id))}
            >
              Use this account for payouts
            </Button>
          </div>
        )}
      </Card>

      {vendor.status === "approved" || vendor.status === "suspended" ? (
        <MoneyCard vendorId={vendor.id} suspended={vendor.status === "suspended"} />
      ) : null}

      {asking && (
        <ReasonModal
          title={
            asking.kind === "reject"
              ? "Send the application back"
              : asking.kind === "suspend"
                ? "Suspend this shop"
                : `Reject ${asking.doc.label}`
          }
          description={
            asking.kind === "reject"
              ? "The owner is emailed your reason and can fix things and submit again."
              : asking.kind === "suspend"
                ? "Their products leave the store and they are signed out at once. The owner is emailed your reason."
                : "The vendor sees this note and can upload a new copy."
          }
          label={asking.kind === "document" ? "What's wrong with it?" : "Reason"}
          minLength={asking.kind === "document" ? 3 : 5}
          confirm={asking.kind === "suspend" ? "Suspend shop" : "Send"}
          busy={busy}
          problem={problem}
          onClose={() => {
            setAsking(null);
            setProblem(null);
          }}
          onConfirm={(reason) =>
            run(() =>
              asking.kind === "reject"
                ? api.rejectVendor(id, reason)
                : asking.kind === "suspend"
                  ? api.suspendVendor(id, reason)
                  : api.reviewVendorDocument(vendor.id, asking.doc.id, "rejected", reason),
            )
          }
        />
      )}
    </>
  );
}

function Fact({ label, value, wide }: { label: string; value: string | null; wide?: boolean }) {
  return (
    <div className={wide ? detail.wide : undefined}>
      <dt>{label}</dt>
      <dd>{value || "Not given"}</dd>
    </div>
  );
}

function Bank({ bank, owner }: { bank: VendorBank; owner?: string }) {
  return (
    <p className={detail.bank}>
      <strong>{bank.bankName}</strong> · {bank.accountName} · ending {bank.accountLast4}{" "}
      <StatusBadge
        label={
          bank.nameLooksRelated ? "Name matches the business" : `Check the name${owner ? ` (owner: ${owner})` : ""}`
        }
        tone={bank.nameLooksRelated ? "success" : "warning"}
      />
    </p>
  );
}

/** What this shop has earned and been paid, with a button to pay it now. */
function MoneyCard({ vendorId, suspended }: { vendorId: string; suspended: boolean }) {
  const [version, setVersion] = useState(0);
  const { data, error } = useLoad(() => api.vendorMoney(vendorId), `${vendorId}-${version}`);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const pay = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await api.payVendor(vendorId);
      setVersion((current) => current + 1);
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return null;
  const { balances, canWithdraw, blockedReason } = data.overview;
  return (
    <Card
      title="Earnings"
      aside={
        <Button variant="secondary" size="medium" disabled={busy || !canWithdraw || suspended} onClick={pay}>
          Pay {formatNaira(balances.available)} now
        </Button>
      }
    >
      <dl className={detail.facts}>
        <Fact label="Available to withdraw" value={formatNaira(balances.available)} />
        <Fact label="Held for return windows" value={formatNaira(balances.pending)} />
        <Fact label="Paid out so far" value={formatNaira(balances.paidOut)} />
      </dl>
      {!canWithdraw && blockedReason && <p className={detail.hint}>{blockedReason}</p>}
      {problem && <ErrorNote>{problem}</ErrorNote>}
      {data.payouts.length > 0 && (
        <ul className={detail.docs}>
          {data.payouts.map((payout) => (
            <li key={payout.id} className={detail.doc}>
              <div className={detail.docText}>
                <strong>{formatNaira(payout.amount)}</strong>
                <span>
                  {payout.bank} · {ago(payout.requestedAt)}
                </span>
                {payout.failureReason && <span className={detail.note}>{payout.failureReason}</span>}
              </div>
              <StatusBadge label={PAYOUT_STATUS[payout.status].label} tone={PAYOUT_STATUS[payout.status].tone} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
