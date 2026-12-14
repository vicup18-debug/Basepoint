import type { Metadata } from "next";
import { InfoPage, InfoSection } from "@/components/info/InfoPage";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";

export const metadata: Metadata = { title: "Find a store" };

/** "Find a store near you" in the footer. Nearest first when the shopper has a default address. */
export default async function StoresPage() {
  const branches = await safely(serverApi.pickupBranches({}));
  return (
    <InfoPage
      title="Find a store near you"
      breadcrumb="Stores"
      intro="Shop in person, or collect an online order from any of these branches."
    >
      {(branches ?? []).map((branch) => (
        <InfoSection key={branch.id} title={branch.label}>
          <p>
            {branch.address}. {branch.hoursLabel}.
            {branch.distanceKm !== null && ` ${branch.distanceKm}km from your address.`}
          </p>
          <p>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${branch.label}, ${branch.address}`)}`}
              target="_blank"
              rel="noreferrer"
            >
              Directions
            </a>
          </p>
        </InfoSection>
      ))}
    </InfoPage>
  );
}
