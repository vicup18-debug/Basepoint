import type { Metadata } from "next";
import Link from "next/link";
import { InfoPage, InfoSection, Placeholder } from "@/components/info/InfoPage";

export const metadata: Metadata = { title: "Privacy policy" };

/** PLACEHOLDER: the legal text comes from Sidi and Sons. */
export default function Page() {
  return (
    <InfoPage title="Privacy policy" breadcrumb="Privacy policy">
      <InfoSection title="Privacy policy">
        <p>
          <Placeholder>[To be provided by Sidi and Sons]</Placeholder> This page will set out what personal information
          we collect (such as your name, phone number, email and addresses), why, how long we keep it and how to ask us
          to delete it.
        </p>
        <p>
          Questions in the meantime? <Link href="/help#contact">Contact us</Link>.
        </p>
      </InfoSection>
    </InfoPage>
  );
}
