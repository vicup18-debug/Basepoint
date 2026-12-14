"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Check, Clock, House, Phone, Printer, Truck } from "lucide-react";
import type { AdminOrderDetailDto, AdminOrderItemDto } from "@sidi/shared";
import { Button, SelectField, TextField, cx } from "@sidi/ui";
import { api } from "@/lib/api";
import { formatNaira, formatPhone, toKobo } from "@/lib/format";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, Modal, Overline, PageHeader, StatusBadge } from "@/components/ui";
import { PackingSlip } from "./PackingSlip";
import styles from "./order.module.css";

type Run = (work: () => Promise<AdminOrderDetailDto>) => Promise<void>;

/** "Admin: Order detail" and "Order detail (third-party rider)". */
export default function OrderDetailPage() {
  return (
    <Suspense fallback={<Loading />}>
      <OrderDetail />
    </Suspense>
  );
}

function OrderDetail() {
  const { id } = useParams<{ id: string }>();
  const printing = useSearchParams().get("print") === "1";
  const { refresh } = useAdmin();
  const { data: order, error, setData } = useLoad(() => api.order(id), id);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (printing && order) window.setTimeout(() => window.print(), 300);
  }, [printing, order]);

  const run: Run = async (work) => {
    setBusy(true);
    setActionError(null);
    try {
      setData(await work());
      void refresh();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!order) return <Loading />;

  return (
    <>
      <div className="no-print" style={{ display: "contents" }}>
        <PageHeader
          crumbs={[{ label: "Orders", href: "/orders" }, { label: order.orderNumber }]}
          title={`Order ${order.orderNumber}`}
          badge={<StatusBadge label={order.statusLabel} tone={order.statusTone} />}
          subtitle={order.subtitle}
          actions={
            <>
              {order.canCancel && (
                <button type="button" className={styles.cancelLink} onClick={() => setCancelling(true)}>
                  Cancel order
                </button>
              )}
              <Button
                variant="tonal"
                size="medium"
                icon={<Printer aria-hidden strokeWidth={2} />}
                onClick={() => window.print()}
              >
                Print packing slip
              </Button>
            </>
          }
        />
        {actionError && <ErrorNote>{actionError}</ErrorNote>}
        <div className={styles.columns}>
          <div className={styles.left}>
            <Progress order={order} run={run} busy={busy} />
            <Items order={order} run={run} busy={busy} />
            <Card title="Activity">
              <ul className={styles.activity}>
                {order.activity.map((row, index) => (
                  <li key={`${row.time}-${index}`}>
                    <span className={styles.activityTime}>{row.time}</span>
                    <span>{row.text}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
          <div className={styles.right}>
            <Card
              title="Customer"
              aside={
                order.customer.phone && (
                  <a href={`tel:${order.customer.phone}`} className={styles.call}>
                    <Phone aria-hidden strokeWidth={2} />
                    Call
                  </a>
                )
              }
            >
              <div className={styles.customer}>
                <strong>{order.customer.name}</strong>
                <span>{[formatPhone(order.customer.phone), order.customer.email].filter(Boolean).join("  ·  ")}</span>
                <span className={styles.quiet}>{order.customer.ordersLabel}</span>
              </div>
            </Card>
            {order.delivery && (
              <Card title="Delivery">
                <ul className={styles.lines}>
                  <li>
                    <House aria-hidden strokeWidth={2} />
                    {order.delivery.address}
                  </li>
                  {order.delivery.distance && (
                    <li>
                      <Truck aria-hidden strokeWidth={2} />
                      {order.delivery.distance}
                    </li>
                  )}
                  {order.delivery.note && (
                    <li>
                      <Clock aria-hidden strokeWidth={2} />
                      {order.delivery.note}
                    </li>
                  )}
                </ul>
              </Card>
            )}
            {order.pickup && (
              <Card title="Pickup">
                <ul className={styles.lines}>
                  <li>
                    <House aria-hidden strokeWidth={2} />
                    Collect from {order.pickup.branch} branch
                  </li>
                </ul>
              </Card>
            )}
            {order.rider && <Rider order={order} run={run} busy={busy} />}
            <Payment order={order} run={run} busy={busy} />
          </div>
        </div>
      </div>
      <PackingSlip order={order} />
      {cancelling && (
        <CancelDialog
          order={order}
          onClose={() => setCancelling(false)}
          onDone={(next) => {
            setData(next);
            setCancelling(false);
            void refresh();
          }}
        />
      )}
    </>
  );
}

// ---------- Progress and the next step ----------

const ACTION_PATH: Record<NonNullable<NonNullable<AdminOrderDetailDto["next"]>["action"]>, string> = {
  start_picking: "start-picking",
  mark_packed: "packed",
  ready_for_pickup: "ready-for-pickup",
  collected: "collected",
  handed_to_rider: "handed-to-rider",
  on_the_way: "on-the-way",
  delivered: "delivered",
};

function Progress({ order, run, busy }: { order: AdminOrderDetailDto; run: Run; busy: boolean }) {
  const next = order.next;
  // Pay on delivery / at pickup: say how the customer paid when handing it over.
  const collecting =
    order.payment.stateLabel === "Due on delivery" && (next?.action === "delivered" || next?.action === "collected");
  const [method, setMethod] = useState<"transfer" | "card" | "cash">("transfer");
  const [hint, setHint] = useState<string | null>(null);
  const waiting = order.items.filter((item) => !item.picked && !item.unavailable);
  const act = () => {
    if (!next?.action) return;
    if (next.action === "mark_packed" && waiting.length) {
      setHint(`Pick or mark unavailable first: ${waiting.map((item) => item.name).join(", ")}.`);
      return;
    }
    setHint(null);
    void run(() => api.orderAction(order.id, ACTION_PATH[next.action!], collecting ? { method } : {}));
  };
  return (
    <Card title="Progress">
      <ol className={styles.steps}>
        {order.steps.map((step, index) => (
          <li key={step.label} className={cx(styles.step, styles[step.state])}>
            <span className={styles.track}>
              <span className={styles.dot}>
                {step.state === "done" && <Check aria-hidden strokeWidth={3} />}
                {step.state === "current" && <span className={styles.inner} />}
              </span>
              {index < order.steps.length - 1 && <span className={styles.line} />}
            </span>
            <span className={styles.stepLabel}>{step.label}</span>
            {step.detail && <span className={styles.stepDetail}>{step.detail}</span>}
          </li>
        ))}
      </ol>
      {next && (
        <div className={styles.next}>
          <div className={styles.nextText}>
            <strong>{next.title}</strong>
            <span>{next.detail}</span>
          </div>
          {collecting && (
            <label className={styles.method}>
              <span className="visually-hidden">How the customer paid</span>
              <select value={method} onChange={(event) => setMethod(event.target.value as typeof method)}>
                <option value="transfer">Paid by transfer</option>
                <option value="card">Paid by card (POS)</option>
                {/* Dispatch riders take transfer or POS only; cash is fine at the pickup counter. */}
                {order.fulfillmentType === "pickup" && <option value="cash">Paid in cash</option>}
              </select>
            </label>
          )}
          {next.action && next.actionLabel && (
            <Button
              variant="brand"
              size="medium"
              onClick={act}
              disabled={busy || (next.disabled && next.action !== "mark_packed")}
            >
              {next.actionLabel}
            </Button>
          )}
        </div>
      )}
      {hint && <ErrorNote>{hint}</ErrorNote>}
    </Card>
  );
}

// ---------- Items to pick ----------

function Items({ order, run, busy }: { order: AdminOrderDetailDto; run: Run; busy: boolean }) {
  const picking = order.next?.action === "mark_packed";
  return (
    <Card
      title={picking || order.pickedCount < order.itemTotal ? "Items to pick" : "Items"}
      aside={
        <span className={styles.picked}>
          {order.pickedCount} of {order.itemTotal} picked
        </span>
      }
    >
      <ul className={styles.items}>
        {order.items.map((item) => (
          <ItemRow key={item.id} order={order} item={item} picking={picking} run={run} busy={busy} />
        ))}
      </ul>
    </Card>
  );
}

function ItemRow({
  order,
  item,
  picking,
  run,
  busy,
}: {
  order: AdminOrderDetailDto;
  item: AdminOrderItemDto;
  picking: boolean;
  run: Run;
  busy: boolean;
}) {
  const [kg, setKg] = useState(item.actualKg !== null ? String(item.actualKg) : "");
  useEffect(() => setKg(item.actualKg !== null ? String(item.actualKg) : ""), [item.actualKg]);
  const needsWeight = item.soldByWeight && item.actualKg === null;
  const saveWeight = () => {
    const value = Number(kg);
    if (!kg || !Number.isFinite(value) || value <= 0 || value === item.actualKg) return;
    void run(() => api.itemAction(order.id, item.id, "weigh", { kg: value }));
  };
  return (
    <li className={cx(styles.item, item.unavailable && styles.itemOff)}>
      <input
        type="checkbox"
        className={styles.check}
        aria-label={`Picked ${item.name}`}
        checked={item.picked}
        disabled={!picking || busy || item.unavailable || (needsWeight && !item.picked)}
        title={needsWeight ? "Weigh it first" : undefined}
        onChange={(event) =>
          void run(() => api.itemAction(order.id, item.id, "pick", { picked: event.target.checked }))
        }
      />
      {item.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- catalogue images come from the API host
        <img src={item.imageUrl} alt="" className={styles.photo} />
      ) : (
        <span className={styles.photo} />
      )}
      <span className={styles.itemText}>
        <strong>{item.name}</strong>
        <span>{item.detail}</span>
      </span>
      {item.soldByWeight ? (
        <span className={styles.weight}>
          <label className={styles.kg}>
            <span className="visually-hidden">Weight of {item.name} in kg</span>
            <input
              inputMode="decimal"
              value={kg}
              placeholder={item.orderedKg ? String(item.orderedKg) : "0.00"}
              disabled={!picking || busy || item.unavailable}
              onChange={(event) => setKg(event.target.value.replace(/[^\d.]/g, ""))}
              onBlur={saveWeight}
              onKeyDown={(event) => event.key === "Enter" && saveWeight()}
            />
            <span>kg</span>
          </label>
          {item.refund > 0 && <span className={styles.refund}>Refund {formatNaira(item.refund)}</span>}
        </span>
      ) : (
        <span className={styles.qty}>Qty {item.quantity}</span>
      )}
      <span className={styles.price}>
        {item.unavailable ? <s>{formatNaira(item.lineTotal)}</s> : formatNaira(item.finalLineTotal ?? item.lineTotal)}
      </span>
      <span className={styles.itemAction}>
        {picking && !item.picked && !item.unavailable && (
          <button
            type="button"
            className={styles.unavailable}
            disabled={busy}
            onClick={() => void run(() => api.itemAction(order.id, item.id, "unavailable", { unavailable: true }))}
          >
            Mark unavailable
          </button>
        )}
        {item.unavailable && (
          <span className={styles.offLabel}>
            Unavailable
            {picking && (
              <button
                type="button"
                className={styles.undo}
                disabled={busy}
                onClick={() => void run(() => api.itemAction(order.id, item.id, "unavailable", { unavailable: false }))}
              >
                Undo
              </button>
            )}
          </span>
        )}
      </span>
    </li>
  );
}

// ---------- Rider ----------

function Rider({ order, run, busy }: { order: AdminOrderDetailDto; run: Run; busy: boolean }) {
  const rider = order.rider!;
  // Riders come from dispatch companies: staff book one by phone or WhatsApp, then assign them here.
  const choices = rider.options.filter((option) => option.selectable);
  const [chosen, setChosen] = useState(choices[0]?.id ?? "");
  const pick = choices.find((option) => option.id === chosen);
  const [fee, setFee] = useState(pick?.feePerDelivery ? String(pick.feePerDelivery / 100) : "");
  const [changing, setChanging] = useState(false);
  useEffect(() => {
    if (pick?.feePerDelivery) setFee(String(pick.feePerDelivery / 100));
  }, [pick?.id, pick?.feePerDelivery]);

  if (rider.assigned && !changing) {
    const a = rider.assigned;
    return (
      <Card title="Rider">
        <div className={styles.assigned}>
          <span className={styles.avatar}>
            {a.name
              .split(" ")
              .map((p) => p[0])
              .slice(0, 2)
              .join("")}
          </span>
          <span className={styles.itemText}>
            <strong>{a.name}</strong>
            <span>
              {[a.provider, a.fee ? `fee ${formatNaira(a.fee)}` : null, a.statusLabel].filter(Boolean).join(" · ")}
            </span>
          </span>
          <a href={`tel:${a.phone}`} className={styles.call} aria-label={`Call ${a.name}`}>
            <Phone aria-hidden strokeWidth={2} />
          </a>
        </div>
        <p className={styles.fine}>
          {a.inApp
            ? `${a.name.split(" ")[0]} is on duty in the rider app and updates the delivery there. You can also update it here.`
            : `${a.name.split(" ")[0]} isn't using the rider app right now: update On the way and Delivered here when they call.`}
        </p>
        {rider.canAssign && (
          <Button variant="ghost" size="medium" onClick={() => setChanging(true)}>
            Change rider
          </Button>
        )}
      </Card>
    );
  }

  const chosenName = pick?.name.split(" ")[0];
  const assign = () => {
    void run(async () => {
      const next = await api.orderAction(order.id, "assign-rider", { riderId: chosen, fee: fee ? toKobo(fee) : null });
      setChanging(false);
      return next;
    });
  };

  return (
    <Card title="Rider">
      {rider.noFreeRiderNote && <p className={styles.warningNote}>{rider.noFreeRiderNote}</p>}
      {choices.length === 0 ? (
        <p className={styles.quiet}>
          No riders taking orders. Add the rider your dispatch company sends on the Riders page.
        </p>
      ) : (
        <>
          <SelectField
            label="Rider"
            value={chosen}
            onChange={(event) => setChosen(event.target.value)}
            options={choices.map((option) => ({
              value: option.id,
              label: option.provider ? `${option.name} · ${option.provider}` : option.name,
            }))}
            helper={pick ? `${pick.statusLabel} · ${formatPhone(pick.phone)}` : undefined}
          />
          <TextField
            label="Fee agreed for this delivery"
            inputMode="numeric"
            value={fee ? `₦${Number(fee).toLocaleString("en-NG")}` : ""}
            placeholder="₦1,000"
            onChange={(event) => setFee(event.target.value.replace(/[^\d]/g, ""))}
            helper="Recorded for accounts. The customer still pays the normal delivery fee."
          />
          <Button
            variant="tonal"
            size="medium"
            fullWidth
            disabled={busy || !chosen || !fee || !rider.canAssign}
            onClick={assign}
          >
            {chosenName ? `Assign ${chosenName}` : "Assign rider"}
          </Button>
          <p className={styles.fine}>
            {chosenName ?? "The rider"} gets an SMS with the pickup and drop-off details and sees the order in the rider
            app. If they don&apos;t use the app, update On the way and Delivered here.
          </p>
        </>
      )}
      {changing && (
        <Button variant="ghost" size="medium" onClick={() => setChanging(false)}>
          Keep {rider.assigned?.name.split(" ")[0]}
        </Button>
      )}
    </Card>
  );
}

// ---------- Payment ----------

function Payment({ order, run, busy }: { order: AdminOrderDetailDto; run: Run; busy: boolean }) {
  const p = order.payment;
  return (
    <Card
      title="Payment"
      aside={
        <StatusBadge
          label={p.stateLabel}
          tone={
            p.stateTone === "success"
              ? "success"
              : p.stateTone === "warning"
                ? "warning"
                : p.stateTone === "error"
                  ? "error"
                  : "neutral"
          }
        />
      }
    >
      <dl className={styles.money}>
        {p.rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd className={row.tone === "success" ? styles.success : undefined}>{formatNaira(row.value)}</dd>
          </div>
        ))}
      </dl>
      {p.refundNote && <p className={styles.fine}>{p.refundNote}</p>}
      {p.canApproveRefund && (
        <Button
          variant="brand"
          size="medium"
          fullWidth
          disabled={busy}
          onClick={() => void run(() => api.orderAction(order.id, "approve-refund"))}
        >
          Approve refund of {formatNaira(p.refundDue)}
        </Button>
      )}
    </Card>
  );
}

// ---------- Cancel order ----------

function CancelDialog({
  order,
  onClose,
  onDone,
}: {
  order: AdminOrderDetailDto;
  onClose: () => void;
  onDone: (next: AdminOrderDetailDto) => void;
}) {
  const [reasons, setReasons] = useState<{ value: string; label: string }[]>([]);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      .cancelReasons()
      .then((list) => {
        setReasons(list);
        setReason((current) => current || list[0]?.value || "");
      })
      .catch(() => setReasons([]));
  }, []);
  const c = order.cancel;
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(await api.orderAction(order.id, "cancel", { reason, note: note.trim() || undefined }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't cancel the order.");
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Cancel order ${order.orderNumber}?`}
      description={`${order.customer.name} will get an SMS and email straight away. This cannot be undone.`}
      onClose={onClose}
    >
      <SelectField
        label="Reason"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        options={reasons}
      />
      <TextField
        label="Note to the customer (optional)"
        placeholder={`For example: sorry, the vitamins sold out at ${order.branchName} today`}
        value={note}
        maxLength={255}
        onChange={(event) => setNote(event.target.value)}
      />
      {c && (
        <div className={styles.refundBox}>
          <Overline>Refund</Overline>
          {c.totalPaid > 0 ? (
            <>
              <div className={styles.refundRow}>
                <span>Order total paid</span>
                <span>{formatNaira(c.totalPaid)}</span>
              </div>
              <div className={cx(styles.refundRow, styles.refundMain)}>
                <span>{c.refundTo ? `Refund to ${c.refundTo}` : "Refund"}</span>
                <span>{formatNaira(c.refundAmount)}</span>
              </div>
            </>
          ) : null}
          <p className={styles.fine}>{c.note}</p>
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className={styles.modalActions}>
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Keep order
        </Button>
        <Button variant="brand" onClick={submit} disabled={busy || !reason}>
          {busy
            ? "Cancelling…"
            : c && c.refundAmount > 0
              ? `Cancel and refund ${formatNaira(c.refundAmount)}`
              : "Cancel order"}
        </Button>
      </div>
    </Modal>
  );
}
