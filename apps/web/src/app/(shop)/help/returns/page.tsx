import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage, InfoSection, Placeholder } from "@/components/info/InfoPage";

export const metadata: Metadata = { title: "Returns and refunds" };

export default function ReturnsHelpPage() {
  return (
    <InfoPage title="Returns and refunds">
      <InfoSection id="returns" title="Returns">
        <ul>
          <li>
            <Placeholder>[Return window]</Placeholder> for eligible items, unused and in their packaging.
          </li>
          <li>
            Fresh food and other perishables cannot be returned. If something is wrong when it arrives, tell us and we
            will refund it.
          </li>
          <li>
            To return something, <Link href="/help#contact">contact us</Link> with your order number.
          </li>
        </ul>
      </InfoSection>
      <InfoSection id="refunds" title="Refunds">
        <ul>
          <li>
            Items sold by weight are priced at packing. If they weigh less than you paid for, we refund the difference.
          </li>
          <li>If you cancel a paid order before it is packed, we refund the full amount to how you paid.</li>
          <li>Card and transfer refunds usually reach you in 3 to 5 working days.</li>
        </ul>
        <p>
          The full terms are in our <Link href="/refund-policy">refund policy</Link>.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
