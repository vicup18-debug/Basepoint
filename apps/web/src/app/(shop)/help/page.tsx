import type { Metadata } from "next";
import Link from "next/link";
import { DELIVERY_ETA_MINUTES, PICKUP_READY_MINUTES } from "@sidi/shared";
import { InfoPage, InfoSection, Placeholder } from "@/components/info/InfoPage";

export const metadata: Metadata = { title: "Help and FAQs" };

/** "Need help?", "Need help with this order?" and FAQs in the footer land here. */
export default async function HelpPage({ searchParams }: { searchParams: Promise<{ order?: string }> }) {
  const { order } = await searchParams;
  const orderNumber = order && /^SS-\d+$/i.test(order) ? order.toUpperCase() : null;
  return (
    <InfoPage title="Help and FAQs" intro="Answers to common questions, and how to reach us.">
      <InfoSection id="contact" title={orderNumber ? `Help with order ${orderNumber}` : "Contact us"}>
        {orderNumber && (
          <p>
            Tell us your order number, <strong>{orderNumber}</strong>, and what went wrong. You can also{" "}
            <Link href={`/orders/${orderNumber}`} prefetch={false}>
              follow the order
            </Link>{" "}
            to see where it is.
          </p>
        )}
        <ul>
          <li>
            Call <Placeholder>[phone number]</Placeholder>
          </li>
          <li>
            WhatsApp <Placeholder>[number]</Placeholder>
          </li>
          <li>
            Email <Placeholder>[email address]</Placeholder>
          </li>
        </ul>
        <p>
          We answer every day during store hours (<Link href="/stores">see our branches</Link>).
        </p>
      </InfoSection>

      <InfoSection id="ordering" title="Ordering">
        <p>
          <strong>Do I need an account?</strong> No. You can check out with your name and phone number. Signing in with
          your phone keeps your addresses, saved items and orders together.
        </p>
        <p>
          <strong>How do I sign in?</strong> Enter your phone number and we text you a 6-digit code. If you set a
          password, you can also sign in with your email.
        </p>
        <p>
          <strong>Can I change my order?</strong> Before we start packing, you can cancel it from the order page and
          place a new one. Once a rider has it, contact us.
        </p>
      </InfoSection>

      <InfoSection id="delivery" title="Delivery and pickup">
        <p>
          Delivery usually arrives {DELIVERY_ETA_MINUTES.min} to {DELIVERY_ETA_MINUTES.max} minutes after your order is
          packed. Pickup orders are ready in about {PICKUP_READY_MINUTES} minutes.{" "}
          <Link href="/help/delivery">More about delivery and pickup</Link>.
        </p>
      </InfoSection>

      <InfoSection id="payments" title="Paying">
        <p>
          Pay by card, bank transfer or mobile money through our payment partner, Paystack. We never see or store your
          full card details. Cards you pay with are saved to your account so you can remove them at any time.
        </p>
        <p>
          <strong>Promo codes:</strong> enter them in your cart. SIDI10 gives 10% off your first order over ₦10,000.
        </p>
      </InfoSection>

      <InfoSection id="returns" title="Returns and refunds">
        <p>
          Items sold by weight are priced at packing: if they weigh less, we refund the difference.{" "}
          <Link href="/help/returns">Returns and refunds</Link>.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
