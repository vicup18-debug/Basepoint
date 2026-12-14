import { ReviewStep } from "@/components/checkout/ReviewStep";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";

export default async function CheckoutReviewPage() {
  const [me, addresses] = await Promise.all([safely(serverApi.me()), safely(serverApi.addresses())]);
  return <ReviewStep shopper={me?.shopper ?? null} savedAddresses={addresses ?? []} />;
}
