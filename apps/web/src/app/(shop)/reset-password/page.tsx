import type { Metadata } from "next";
import HomePage from "../page";
import { OpenResetDialog } from "@/components/auth/OpenResetDialog";

export const metadata: Metadata = { title: "Set a new password" };

/** Where the "Reset your password" email links to: Home, with the new-password dialog open. */
export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <>
      <HomePage />
      <OpenResetDialog token={token ?? null} />
    </>
  );
}
