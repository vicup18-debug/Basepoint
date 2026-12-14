"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { AlertCircle, Tag } from "lucide-react";
import { looksLikeEmail, type AuthStepDto, type ShopperDto } from "@sidi/shared";
import { Button, Checkbox, Dialog, TextField } from "@sidi/ui";
import { ApiError, storeApi } from "@/lib/api";
import { CodeInput } from "./CodeInput";
import styles from "./Auth.module.css";

export type AuthStart = "start" | "forgot";

type Screen =
  | { name: "start"; error?: string | null }
  | { name: "code"; step: AuthStepDto }
  | { name: "password"; email: string; firstName: string }
  | { name: "create"; phone: string; displayPhone: string }
  | { name: "forgot"; email: string }
  | { name: "forgot_sent"; email: string }
  | { name: "reset"; token: string };

const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Something went wrong. Please try again.";

/**
 * The sign-in dialogs from the design: "Welcome to Sidi & Sons", "Enter your code",
 * "Welcome back" (password), "Create your account" and "Reset your password".
 */
export function AuthDialog({
  start,
  resetToken,
  onClose,
  onSignedIn,
}: {
  start: AuthStart;
  /** From the emailed link (/reset-password?token=…): opens on "Set a new password". */
  resetToken?: string;
  onClose: () => void;
  onSignedIn: (shopper: ShopperDto) => void;
}) {
  const [screen, setScreen] = useState<Screen>(
    resetToken
      ? { name: "reset", token: resetToken }
      : start === "forgot"
        ? { name: "forgot", email: "" }
        : { name: "start" },
  );
  const [identifier, setIdentifier] = useState("");
  const headingId = "auth-title";

  const afterStart = (step: AuthStepDto, value: string) => {
    if (step.next === "code") setScreen({ name: "code", step });
    else if (step.next === "password") setScreen({ name: "password", email: step.email!, firstName: step.firstName! });
    else if (step.next === "create_account") {
      setScreen({ name: "create", phone: step.phone!, displayPhone: step.displayPhone ?? value });
    } else setScreen({ name: "start", error: step.message ?? "We couldn't find that account." });
  };

  return (
    <Dialog labelledBy={headingId} onClose={onClose} width={screen.name === "create" ? 500 : 480} centered>
      <Image className={styles.mark} src="/brand/logo-mark.png" alt="" width={65} height={32} />
      {screen.name === "start" && (
        <StartScreen
          headingId={headingId}
          identifier={identifier}
          setIdentifier={setIdentifier}
          initialError={screen.error ?? null}
          onNext={afterStart}
          onSignedIn={onSignedIn}
        />
      )}
      {screen.name === "code" && (
        <CodeScreen
          headingId={headingId}
          step={screen.step}
          onChangeNumber={() => setScreen({ name: "start" })}
          onSignedIn={onSignedIn}
        />
      )}
      {screen.name === "password" && (
        <PasswordScreen
          headingId={headingId}
          email={screen.email}
          firstName={screen.firstName}
          onDifferentAccount={() => {
            setIdentifier("");
            setScreen({ name: "start" });
          }}
          onForgot={() => setScreen({ name: "forgot", email: screen.email })}
          onSignedIn={onSignedIn}
        />
      )}
      {screen.name === "create" && (
        <CreateScreen
          headingId={headingId}
          phone={screen.phone}
          displayPhone={screen.displayPhone}
          onNext={(step) => setScreen({ name: "code", step })}
        />
      )}
      {screen.name === "forgot" && (
        <ForgotScreen
          headingId={headingId}
          initialEmail={screen.email}
          onSent={(email) => setScreen({ name: "forgot_sent", email })}
          onBack={() => setScreen({ name: "start" })}
        />
      )}
      {screen.name === "reset" && (
        <ResetScreen
          headingId={headingId}
          token={screen.token}
          onForgot={() => setScreen({ name: "forgot", email: "" })}
          onSignedIn={onSignedIn}
        />
      )}
      {screen.name === "forgot_sent" && (
        <>
          <Heading id={headingId} title="Check your email">
            If there&apos;s an account for {screen.email}, we&apos;ve sent a link to set a new password. It works for
            one hour.
          </Heading>
          <button type="button" className={styles.link} onClick={() => setScreen({ name: "start" })}>
            Back to sign in
          </button>
        </>
      )}
    </Dialog>
  );
}

function Heading({ id, title, children }: { id: string; title: string; children?: React.ReactNode }) {
  return (
    <div className={styles.heading}>
      <h2 id={id} className="t-h3">
        {title}
      </h2>
      {children && <p className={styles.subtitle}>{children}</p>}
    </div>
  );
}

function ErrorNote({ message }: { message: string }) {
  return (
    <p className={styles.error} role="alert">
      <AlertCircle aria-hidden strokeWidth={2} />
      {message}
    </p>
  );
}

function StartScreen({
  headingId,
  identifier,
  setIdentifier,
  initialError,
  onNext,
  onSignedIn,
}: {
  headingId: string;
  identifier: string;
  setIdentifier: (value: string) => void;
  initialError: string | null;
  onNext: (step: AuthStepDto, value: string) => void;
  onSignedIn: (shopper: ShopperDto) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = identifier.trim();
    const digits = value.replace(/\D/g, "");
    if (!looksLikeEmail(value) && digits.length < 10) {
      setError("Enter your phone number (0803 123 4567) or email address.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onNext(await storeApi.authStart(value), value);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Heading id={headingId} title="Welcome to Sidi & Sons">
        Use your phone number or email to sign in or create an account.
      </Heading>
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField
          label="Phone number or email"
          placeholder="0803 123 4567"
          autoComplete="username"
          inputMode="email"
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          error={error}
        />
        <Button type="submit" fullWidth disabled={busy}>
          {busy ? "Checking…" : "Continue"}
        </Button>
      </form>
      <p className={styles.or}>or</p>
      <GoogleButton onSignedIn={onSignedIn} onError={setError} />
      <p className={styles.fine}>
        By continuing, you agree to our{" "}
        <Link href="/terms" prefetch={false}>
          Terms
        </Link>{" "}
        and{" "}
        <Link href="/privacy" prefetch={false}>
          Privacy policy
        </Link>
        .
      </p>
    </>
  );
}

function CodeScreen({
  headingId,
  step,
  onChangeNumber,
  onSignedIn,
}: {
  headingId: string;
  step: AuthStepDto;
  onChangeNumber: () => void;
  onSignedIn: (shopper: ShopperDto) => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devCode, setDevCode] = useState(step.devCode ?? null);
  const [resendAt, setResendAt] = useState(() => Date.now() + (step.resendInSeconds ?? 60) * 1000);
  const [now, setNow] = useState(Date.now());
  const submitted = useRef("");

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const verify = async (value: string) => {
    if (value.length !== 6) {
      setError("Enter the 6-digit code we sent you.");
      return;
    }
    if (submitted.current === value) return;
    submitted.current = value;
    setBusy(true);
    setError(null);
    try {
      const result = await storeApi.authVerify(step.phone!, value);
      onSignedIn(result.shopper);
    } catch (caught) {
      setError(messageOf(caught));
      submitted.current = "";
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      const next = await storeApi.authResend(step.phone!);
      setResendAt(Date.now() + (next.resendInSeconds ?? 60) * 1000);
      setDevCode(next.devCode ?? null);
      setCode("");
    } catch (caught) {
      setError(messageOf(caught));
    }
  };

  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const countdown = `${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, "0")}`;

  return (
    <>
      <Heading id={headingId} title="Enter your code">
        {step.message ? `${step.message} ` : ""}We sent a 6-digit code to {step.displayPhone}.
      </Heading>
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          void verify(code);
        }}
        noValidate
      >
        <CodeInput
          value={code}
          onChange={(value) => {
            setCode(value);
            if (value.length === 6) void verify(value);
          }}
          invalid={Boolean(error)}
          disabled={busy}
        />
        {devCode && <p className={styles.devCode}>Development code: {devCode}</p>}
        {error && <ErrorNote message={error} />}
        <p className={styles.inline}>
          <span>Did not get it?</span>
          {wait > 0 ? (
            <span className={styles.muted}>Resend in {countdown}</span>
          ) : (
            <button type="button" className={styles.link} onClick={() => void resend()}>
              Resend
            </button>
          )}
        </p>
        <Button type="submit" fullWidth disabled={busy}>
          {busy ? "Checking…" : "Verify"}
        </Button>
      </form>
      <p className={styles.inline}>
        <span>Wrong number?</span>
        <button type="button" className={styles.link} onClick={onChangeNumber}>
          Change it
        </button>
      </p>
    </>
  );
}

function PasswordScreen({
  headingId,
  email,
  firstName,
  onDifferentAccount,
  onForgot,
  onSignedIn,
}: {
  headingId: string;
  email: string;
  firstName: string;
  onDifferentAccount: () => void;
  onForgot: () => void;
  onSignedIn: (shopper: ShopperDto) => void;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!password) {
      setError("Enter your password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSignedIn((await storeApi.authPassword(email, password)).shopper);
    } catch (caught) {
      setError(messageOf(caught));
      setBusy(false);
    }
  };

  return (
    <>
      <div className={styles.heading}>
        <h2 id={headingId} className="t-h3">
          Welcome back, {firstName}
        </h2>
        <p className={styles.subtitle}>{email}</p>
        <button type="button" className={styles.link} onClick={onDifferentAccount}>
          Use a different account
        </button>
      </div>
      <form className={styles.form} onSubmit={submit} noValidate>
        {/* Lets password managers pair the saved password with this email. */}
        <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={error}
        />
        <div className={styles.right}>
          <button type="button" className={styles.link} onClick={onForgot}>
            Forgot password?
          </button>
        </div>
        <Button type="submit" fullWidth disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </>
  );
}

function CreateScreen({
  headingId,
  phone,
  displayPhone,
  onNext,
}: {
  headingId: string;
  phone: string;
  displayPhone: string;
  onNext: (step: AuthStepDto) => void;
}) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [deals, setDeals] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ fullName?: string; email?: string; form?: string }>({});

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (fullName.trim().length < 2) next.fullName = "Enter your full name.";
    if (email.trim() && !looksLikeEmail(email)) next.email = "Enter a valid email address.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      onNext(
        await storeApi.authSignUp({ phone, fullName: fullName.trim(), email: email.trim(), marketingOptIn: deals }),
      );
    } catch (caught) {
      setErrors({ form: messageOf(caught) });
      setBusy(false);
    }
  };

  return (
    <>
      <Heading id={headingId} title="Create your account">
        No account yet for {displayPhone}. Add your details and we will text you a code to confirm the number.
      </Heading>
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField
          label="Full name"
          placeholder="For example: Ada Okafor"
          autoComplete="name"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          error={errors.fullName}
        />
        <TextField
          label="Email address"
          type="email"
          placeholder="you@example.com"
          autoComplete="email"
          helper="For receipts and order updates."
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
        />
        <Checkbox
          label="Send me deals by SMS and WhatsApp"
          checked={deals}
          onChange={(event) => setDeals(event.target.checked)}
        />
        {errors.form && <ErrorNote message={errors.form} />}
        <Button type="submit" fullWidth disabled={busy}>
          {busy ? "Sending your code…" : "Continue"}
        </Button>
      </form>
      <p className={styles.offer}>
        <Tag aria-hidden strokeWidth={2} />
        Your first order gets 10% off with SIDI10
      </p>
    </>
  );
}

function ForgotScreen({
  headingId,
  initialEmail,
  onSent,
  onBack,
}: {
  headingId: string;
  initialEmail: string;
  onSent: (email: string) => void;
  onBack: () => void;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!looksLikeEmail(email)) {
      setError("Enter the email address on your account.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await storeApi.authForgot(email.trim());
      onSent(email.trim());
    } catch (caught) {
      setError(messageOf(caught));
      setBusy(false);
    }
  };

  return (
    <>
      <Heading id={headingId} title="Reset your password">
        Enter the email on your account and we will send you a link to set a new password.
      </Heading>
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={error}
        />
        <Button type="submit" fullWidth disabled={busy}>
          {busy ? "Sending…" : "Send reset link"}
        </Button>
      </form>
      <button type="button" className={styles.link} onClick={onBack}>
        Back to sign in
      </button>
    </>
  );
}

/** Not in the design: where the "Reset your password" email link lands. Styled like the other dialogs. */
function ResetScreen({
  headingId,
  token,
  onForgot,
  onSignedIn,
}: {
  headingId: string;
  token: string;
  onForgot: () => void;
  onSignedIn: (shopper: ShopperDto) => void;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSignedIn((await storeApi.authReset(token, password)).shopper);
    } catch (caught) {
      setError(messageOf(caught));
      setExpired(caught instanceof ApiError && caught.status === 400 && /expired|used/i.test(caught.message));
      setBusy(false);
    }
  };

  return (
    <>
      <Heading id={headingId} title="Set a new password">
        Choose a password with at least 8 characters. You will be signed in straight after.
      </Heading>
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={error}
        />
        <Button type="submit" fullWidth disabled={busy}>
          {busy ? "Saving…" : "Save and sign in"}
        </Button>
      </form>
      {expired && (
        <button type="button" className={styles.link} onClick={onForgot}>
          Send a new link
        </button>
      )}
    </>
  );
}

interface GoogleCodeClient {
  requestCode: () => void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initCodeClient: (config: {
            client_id: string;
            scope: string;
            ux_mode: "popup";
            callback: (response: { code?: string; error?: string }) => void;
          }) => GoogleCodeClient;
        };
      };
    };
  }
}

function loadGoogle(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Google sign-in couldn't load."));
    document.head.appendChild(script);
  });
}

/** "Continue with Google": Google's popup returns a one-time code; the API swaps it for the account. */
function GoogleButton({
  onSignedIn,
  onError,
}: {
  onSignedIn: (shopper: ShopperDto) => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  const click = async () => {
    setBusy(true);
    try {
      const config = await storeApi.authConfig();
      if (!config.google || !config.googleClientId) {
        onError("Google sign-in isn't set up yet. Use your phone number or email.");
        setBusy(false);
        return;
      }
      await loadGoogle();
      window
        .google!.accounts.oauth2.initCodeClient({
          client_id: config.googleClientId,
          scope: "openid email profile",
          ux_mode: "popup",
          callback: async (response) => {
            if (!response.code) {
              setBusy(false);
              return;
            }
            try {
              onSignedIn((await storeApi.authGoogle(response.code)).shopper);
            } catch (caught) {
              onError(messageOf(caught));
              setBusy(false);
            }
          },
        })
        .requestCode();
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "Google sign-in failed. Try again.");
      setBusy(false);
    }
  };

  return (
    <button type="button" className={styles.google} onClick={() => void click()} disabled={busy}>
      <span className={styles.googleMark} aria-hidden />
      Continue with Google
    </button>
  );
}
