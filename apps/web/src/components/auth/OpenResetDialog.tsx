"use client";

import { useEffect, useRef } from "react";
import { useSession } from "@/lib/session";

export function OpenResetDialog({ token }: { token: string | null }) {
  const { openSignIn } = useSession();
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    openSignIn(token ? { resetToken: token, next: "/" } : { start: "forgot" });
  }, [token, openSignIn]);
  return null;
}
