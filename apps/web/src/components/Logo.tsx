import Link from "next/link";
import { BasePointLogo, type LogoTone } from "@sidi/ui";

/** The Base Point logo as a link home. `mark` shows the square mark alone (collapsed sidebar, small spaces). */
export function Logo({
  variant = "horizontal",
  tone = "light",
  className,
}: {
  variant?: "horizontal" | "mark";
  tone?: LogoTone;
  className?: string;
}) {
  return (
    <Link href="/" className={className} aria-label="Base Point, home">
      <BasePointLogo size={variant === "mark" ? 40 : 36} markOnly={variant === "mark"} tone={tone} />
    </Link>
  );
}
