"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BasePointLogo, Button, TextField } from "@sidi/ui";
import { api } from "@/lib/api";
import { ErrorNote } from "@/components/ui";
import styles from "../auth.module.css";

/** "Sell on Base Point": opens the account and the shop; staff approve it once it is set up. */
export default function ApplyPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    businessName: "",
    ownerName: "",
    email: "",
    phone: "",
    state: "",
    city: "",
    password: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const { state, city, ...required } = form;
    if (Object.values(required).some((value) => !value.trim())) {
      setError("Fill in every field except state and city, which you can add later.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.apply({
        ...required,
        businessName: form.businessName.trim(),
        ownerName: form.ownerName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        ...(state.trim() ? { state: state.trim() } : {}),
        ...(city.trim() ? { city: city.trim() } : {}),
      });
      router.replace("/setup");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't send your application. Try again.");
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
          <h1>Sell on Base Point</h1>
          <p>Open your shop in a few minutes. Our team reviews every shop before it goes live.</p>
        </div>
        <TextField
          label="Shop name"
          placeholder="Ankara House"
          value={form.businessName}
          onChange={set("businessName")}
        />
        <TextField label="Your full name" autoComplete="name" value={form.ownerName} onChange={set("ownerName")} />
        <div className={styles.two}>
          <TextField label="Email" type="email" autoComplete="email" value={form.email} onChange={set("email")} />
          <TextField
            label="Phone"
            type="tel"
            autoComplete="tel"
            placeholder="0812 345 6789"
            value={form.phone}
            onChange={set("phone")}
          />
        </div>
        <div className={styles.two}>
          <TextField label="State" placeholder="Kaduna" value={form.state} onChange={set("state")} />
          <TextField label="City" placeholder="Kaduna" value={form.city} onChange={set("city")} />
        </div>
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          helper="At least 8 characters."
          value={form.password}
          onChange={set("password")}
        />
        {error && <ErrorNote>{error}</ErrorNote>}
        <Button type="submit" variant="brand" fullWidth disabled={busy}>
          {busy ? "Opening your shop…" : "Create my shop"}
        </Button>
        <p className={styles.fine}>
          Already have a shop?{" "}
          <Link href="/sign-in" className={styles.link}>
            Sign in
          </Link>
        </p>
      </form>
    </main>
  );
}
