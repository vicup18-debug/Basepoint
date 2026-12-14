"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";
import type { StoreBranchDto } from "@sidi/shared";
import { Button, PhoneField, cx } from "@sidi/ui";
import { BottomAction, ErrorText, TopBar } from "@/components/ui";
import { ApiError, api, formatPhone, telLink } from "@/lib/api";
import styles from "./sign-in.module.css";

const CODE_LENGTH = 6;
const PHONE_PATTERN = /^(\+?234|0)?[789][01]\d{8}$/;

/** "Rider: Sign in" then "Rider: Enter code". Verifying starts the shift (on duty). */
export default function SignInPage() {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState<{ phone: string; display: string; devCode?: string } | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [branches, setBranches] = useState<StoreBranchDto[] | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);

  // Already signed in: straight to deliveries.
  useEffect(() => {
    api
      .home()
      .then(() => router.replace("/"))
      .catch(() => undefined);
  }, [router]);

  useEffect(() => {
    if (!sent) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [sent]);

  const send = async (number: string) => {
    setBusy(true);
    setError(null);
    try {
      const step = await api.start(number);
      setSent({
        phone: step.phone ?? number,
        display: step.displayPhone ?? formatPhone(number),
        devCode: step.devCode,
      });
      setResendAt(Date.now() + (step.resendInSeconds ?? 60) * 1000);
      setNow(Date.now());
      setCode("");
      window.setTimeout(() => codeInput.current?.focus(), 50);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Couldn't send the code. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const submitPhone = (event: FormEvent) => {
    event.preventDefault();
    const clean = phone.replace(/\s/g, "");
    if (!PHONE_PATTERN.test(clean)) {
      setError("Enter the phone number Sidi & Sons registered for you, e.g. 803 552 1180.");
      return;
    }
    void send(clean);
  };

  const verify = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!sent) return;
    if (code.length !== CODE_LENGTH) {
      setError(`Enter the ${CODE_LENGTH}-digit code we sent you.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.verify(sent.phone, code);
      router.replace("/");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "That code didn't work. Try again.");
      setBusy(false);
    }
  };

  const showBranches = () => {
    if (branches) {
      setBranches(null);
      return;
    }
    api
      .store()
      .then((info) => setBranches(info.branches.filter((branch) => branch.phone)))
      .catch(() => setError("Couldn't load branch numbers. Check your connection."));
  };

  if (sent) {
    const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
    return (
      <form className={styles.codeScreen} onSubmit={verify} noValidate>
        <TopBar
          onBack={() => {
            setSent(null);
            setError(null);
          }}
        />
        <div className={styles.codeContent}>
          <div className={styles.codeHeading}>
            <h1>Enter your code</h1>
            <p>
              We sent a {CODE_LENGTH}-digit code to {sent.display}.
            </p>
          </div>
          <div className={styles.code}>
            <input
              ref={codeInput}
              value={code}
              onChange={(event) => {
                setError(null);
                setCode(event.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH));
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={CODE_LENGTH}
              aria-label={`${CODE_LENGTH}-digit code`}
              aria-invalid={error ? true : undefined}
              autoFocus
            />
            {Array.from({ length: CODE_LENGTH }, (_, index) => {
              const digit = code[index];
              const active = focused && index === Math.min(code.length, CODE_LENGTH - 1);
              return (
                <span
                  key={index}
                  aria-hidden
                  className={cx(
                    styles.box,
                    !digit && styles.boxEmpty,
                    active && styles.boxActive,
                    error && !active && styles.boxError,
                  )}
                >
                  {digit}
                </span>
              );
            })}
          </div>
          {sent.devCode && <p className={styles.devCode}>Development code: {sent.devCode}</p>}
          <ErrorText>{error}</ErrorText>
          <p className={styles.resend}>
            Did not get it?{" "}
            {wait > 0 ? (
              <strong>
                Resend in {Math.floor(wait / 60)}:{String(wait % 60).padStart(2, "0")}
              </strong>
            ) : (
              <button type="button" className={styles.link} disabled={busy} onClick={() => void send(sent.phone)}>
                Resend code
              </button>
            )}
          </p>
        </div>
        <BottomAction>
          <Button type="submit" size="xlarge" fullWidth disabled={busy}>
            {busy ? "Checking…" : "Verify and start"}
          </Button>
        </BottomAction>
      </form>
    );
  }

  return (
    <main className={styles.screen}>
      <div className={styles.hero}>
        {/* The design's hero photo; "Sidi & Sons riders / Ready to ride?" is part of the image. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- static design image */}
        <img src="/hero.png" alt="" />
        <h1 className="visually-hidden">Sidi &amp; Sons riders: ready to ride?</h1>
      </div>
      <form className={styles.sheet} onSubmit={submitPhone} noValidate>
        <div className={styles.heading}>
          <h2>Sign in to start your shift</h2>
          <p>Enter the phone number Sidi &amp; Sons registered for you. We will text you a {CODE_LENGTH}-digit code.</p>
        </div>
        <PhoneField
          label="Phone number"
          placeholder="803 552 1180"
          value={phone}
          onChange={(event) => {
            setError(null);
            setPhone(event.target.value);
          }}
          error={error ?? undefined}
          autoFocus
        />
        <Button type="submit" size="xlarge" fullWidth disabled={busy}>
          {busy ? "Sending…" : "Send code"}
        </Button>
        <p className={styles.help}>
          Number not working?
          <button type="button" className={styles.link} onClick={showBranches} aria-expanded={Boolean(branches)}>
            Call your branch
          </button>
        </p>
        {branches && (
          <div className={styles.branches}>
            {branches.length === 0 && <p>No branch numbers yet. Ask your manager.</p>}
            {branches.map((branch) => (
              <a key={branch.id} href={telLink(branch.phone)}>
                {branch.name}
                <span>
                  <Phone aria-hidden strokeWidth={2} width={14} height={14} /> {formatPhone(branch.phone)}
                </span>
              </a>
            ))}
          </div>
        )}
      </form>
    </main>
  );
}
