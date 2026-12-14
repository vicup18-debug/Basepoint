import Link from "next/link";
import { buttonClassName } from "@sidi/ui";
import { Logo } from "@/components/Logo";

export default function NotFound() {
  return (
    <main
      id="main"
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: 24,
        textAlign: "center",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
        <Logo />
        <h1 className="t-h2">We couldn't find that page</h1>
        <p className="t-body-md" style={{ color: "var(--color-text-secondary)", maxWidth: 380 }}>
          It may have moved, or it isn't ready yet. Everything in the store is a tap away from the home page.
        </p>
        <Link href="/" className={buttonClassName({ variant: "primary", size: "medium" })}>
          Back to the store
        </Link>
      </div>
    </main>
  );
}
