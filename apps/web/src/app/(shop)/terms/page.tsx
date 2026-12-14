import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage, InfoSection, Placeholder } from "@/components/info/InfoPage";

export const metadata: Metadata = { title: "Terms of use" };

/** PLACEHOLDER: the legal text comes from Sidi and Sons. */
export default function Page() {
  return (
    <InfoPage title="Terms of use" breadcrumb="Terms of use">
      <InfoSection title="Terms of use">
        <p>
          <Placeholder>[To be provided by Sidi and Sons]</Placeholder> This page will set out the terms that apply when
          you use this website and place orders.
        </p>
        <p>
          Questions in the meantime? <Link href="/help#contact">Contact us</Link>.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
