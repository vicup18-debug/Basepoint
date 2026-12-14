"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button, TextField } from "@sidi/ui";
import { api } from "@/lib/api";
import { Logo } from "@/components/Logo";
import { ErrorNote, Loading } from "@/components/ui";
import styles from "../sign-in/auth.module.css";

/** The "Invite staff" email link: set a password, then straight into the admin. */
export default function AcceptInvitePage() {
  return (
    <Suspense fallback={<Loading />}>
      <AcceptInvite />
    </Suspense>
  );
}

function AcceptInvite() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [invite, setInvite] = useState<{ fullName: string; email: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      setProblem("This link is incomplete. Open the link in your invite email again.");
      return;
    }
    api
      .invite(token)
      .then(setInvite)
      .catch((caught: unknown) => setProblem(caught instanceof Error ? caught.message : "This invite can't be used."));
  }, [token]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.acceptInvite(token, password);
      router.replace("/");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't set your password. Try again.");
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
          <h1>{invite ? `Welcome, ${invite.fullName.split(" ")[0]}` : "Join the team"}</h1>
          <p>{invite ? `Set a password for ${invite.email}.` : "Set a password to start using the store admin."}</p>
        </div>
        {problem ? (
          <ErrorNote>{problem}</ErrorNote>
        ) : (
          <>
            <TextField
              label="New password"
              type="password"
              autoComplete="new-password"
              helper="At least 8 characters."
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <TextField
              label="Confirm password"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
            {error && <ErrorNote>{error}</ErrorNote>}
            <Button type="submit" variant="brand" fullWidth disabled={busy || !invite}>
              {busy ? "Saving…" : "Set password and sign in"}
            </Button>
          </>
        )}
      </form>
    </main>
  );
}
