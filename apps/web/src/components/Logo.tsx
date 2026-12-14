import Image from "next/image";
import Link from "next/link";

/**
 * Interim lockup from the Figma file ("Logo / Horizontal" and "Logo / Mark").
 * Swap the files in public/brand when Sidi and Sons supplies the official artwork.
 */
export function Logo({ variant = "horizontal", className }: { variant?: "horizontal" | "mark"; className?: string }) {
  const horizontal = variant === "horizontal";
  return (
    <Link href="/" className={className} aria-label="Sidi and Sons Supermarket, home">
      <Image
        src={horizontal ? "/brand/logo-horizontal.png" : "/brand/logo-mark.png"}
        alt=""
        width={horizontal ? 206 : 81}
        height={horizontal ? 36 : 40}
        priority
        style={{ display: "block", height: "auto" }}
      />
    </Link>
  );
}
