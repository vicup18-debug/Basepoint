"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BasePointLogo, Button, TextField } from "@sidi/ui";
import { api } from "@/lib/api";
import { ErrorNote } from "@/components/ui";
import styles from "../auth.module.css";

/** "Sell on Base Point: Sign in": the email and password the shop was opened with. */
export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.signIn(email.trim(), password);
      router.replace("/");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't sign you in. Try again.");
      setBusy(false);
    }
  };

  return (
    <main className={styles.page}>
      <form className={styles.card} onSubmit={submit} noValidate>
        <div className={styles.brand}>
          <BasePointLogo size={32} />
          <span className={styles.tag}>SELLERS</span>
        </div>
        <div className={styles.heading}>
          <h1>Sign in to your shop</h1>
          <p>Manage your products, orders and payouts.</p>
        </div>
        <TextField
          label="Email"
          type="email"
          autoComplete="username"
          placeholder="you@yourshop.ng"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {error && <ErrorNote>{error}</ErrorNote>}
        <Button type="submit" variant="brand" fullWidth disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
        <p className={styles.fine}>
          New here?{" "}
          <Link href="/apply" className={styles.link}>
            Apply to sell on Base Point
          </Link>
        </p>
      </form>
    </main>
  );
}
