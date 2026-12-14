"use client";

import { User } from "lucide-react";
import { Button } from "@sidi/ui";
import { EmptyState } from "@/components/StoreUnavailable";
import { useSession } from "@/lib/session";

/** For pages that need an account (Orders, Account) when nobody is signed in. Not in the design. */
export function SignInPrompt({ title, text, next }: { title: string; text: string; next: string }) {
  const { openSignIn } = useSession();
  return (
    <EmptyState
      icon={<User aria-hidden strokeWidth={2} />}
      title={title}
      action={<Button onClick={() => openSignIn({ next })}>Sign in or create an account</Button>}
    >
      {text}
    </EmptyState>
  );
}
