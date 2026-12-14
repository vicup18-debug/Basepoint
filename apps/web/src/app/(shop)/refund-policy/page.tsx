import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage, InfoSection, Placeholder } from "@/components/info/InfoPage";

export const metadata: Metadata = { title: "Refund policy" };

/** PLACEHOLDER: the legal text comes from Sidi and Sons. */
export default function Page() {
  return (
    <InfoPage title="Refund policy" breadcrumb="Refund policy">
      <InfoSection title="Refund policy">
        <p>
          <Placeholder>[To be provided by Sidi and Sons]</Placeholder> This page will set out when and how refunds are
          made.
        </p>
        <p>
          Questions in the meantime? <Link href="/help#contact">Contact us</Link>.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
