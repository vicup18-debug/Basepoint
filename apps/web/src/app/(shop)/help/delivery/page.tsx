import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_SETTINGS, DELIVERY_ETA_MINUTES, PICKUP_READY_MINUTES, formatNaira } from "@sidi/shared";
import { InfoPage, InfoSection } from "@/components/info/InfoPage";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";

export const metadata: Metadata = { title: "Delivery and pickup" };

export default async function DeliveryHelpPage() {
  // The fee rule and delivery city come from admin Settings.
  const store = await safely(serverApi.store());
  const fee = store?.deliveryFee ?? DEFAULT_SETTINGS.deliveryFee;
  const city = store?.deliveryCity ?? DEFAULT_SETTINGS.deliveryCity;
  return (
    <InfoPage title="Delivery and pickup" intro="Get your order brought to your door, or collect it from a branch.">
      <InfoSection id="delivery" title="Delivery">
        <ul>
          <li>
            Our riders deliver from the nearest Sidi &amp; Sons branch, usually {DELIVERY_ETA_MINUTES.min} to{" "}
            {DELIVERY_ETA_MINUTES.max} minutes after your order is packed.
          </li>
          <li>
            The fee depends on distance: {formatNaira(fee.baseFee)} plus {formatNaira(fee.perKm)} per km, rounded to the
            nearest {formatNaira(fee.roundTo)}. It is at least {formatNaira(fee.minFee)} and never more than{" "}
            {formatNaira(fee.maxFee)}. You see the exact fee at checkout before you pay.
          </li>
          <li>We deliver within {city} for now. Elsewhere, order online and pick up from a branch.</li>
          <li>
            We text you when your order is packed, handed to a rider and on its way. You can call your rider from the
            order page.
          </li>
        </ul>
      </InfoSection>
      <InfoSection id="pickup" title="Pickup">
        <ul>
          <li>Pickup is free. Choose a branch at checkout; the closest one is picked for you.</li>
          <li>Your order is ready in about {PICKUP_READY_MINUTES} minutes. We text you when it is.</li>
          <li>Bring your order number (for example SS-1042) to the counter.</li>
        </ul>
        <p>
          <Link href="/stores">Find a branch near you</Link>
        </p>
      </InfoSection>
    </InfoPage>
  );
}
