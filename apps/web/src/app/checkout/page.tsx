import { DeliveryStep } from "@/components/checkout/DeliveryStep";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";

export default async function CheckoutDeliveryPage() {
  const [me, addresses] = await Promise.all([safely(serverApi.me()), safely(serverApi.addresses())]);
  return <DeliveryStep shopper={me?.shopper ?? null} savedAddresses={addresses ?? []} />;
}
