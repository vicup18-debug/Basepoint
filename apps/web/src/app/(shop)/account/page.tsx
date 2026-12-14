import type { Metadata } from "next";
import { AccountView } from "@/components/account/AccountView";
import { SignInPrompt } from "@/components/auth/SignInPrompt";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";

export const metadata: Metadata = { title: "Account" };

/** "Account": profile, addresses, saved cards and notification settings. */
export default async function AccountPage() {
  const me = await safely(serverApi.me());
  if (!me?.shopper) {
    return (
      <SignInPrompt
        title="Sign in to your account"
        text="Keep your addresses, cards and orders in one place, and check out faster."
        next="/account"
      />
    );
  }
  const [account, addresses] = await Promise.all([safely(serverApi.account()), safely(serverApi.addresses())]);
  if (!account) {
    return (
      <SignInPrompt title="Sign in again" text="Your session has ended. Sign in to see your account." next="/account" />
    );
  }
  return <AccountView account={account} addresses={addresses ?? []} />;
}
