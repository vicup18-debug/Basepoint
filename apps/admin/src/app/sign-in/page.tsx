"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button, TextField } from "@sidi/ui";
import { api } from "@/lib/api";
import { Logo } from "@/components/Logo";
import { ErrorNote } from "@/components/ui";
import styles from "./auth.module.css";

/** "Admin: Sign in": work email and password. */
export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError("Enter your work email and password.");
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
          <Logo />
          <span className={styles.tag}>STORE ADMIN</span>
        </div>
        <div className={styles.heading}>
          <h1>Staff sign in</h1>
          <p>Use the email your manager invited.</p>
        </div>
        <TextField
          label="Work email"
          type="email"
          autoComplete="username"
          placeholder="you@basepoint.name.ng"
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
        <p className={styles.fine}>Forgot your password? Ask the General Manager to reset it.</p>
      </form>
    </main>
  );
}
