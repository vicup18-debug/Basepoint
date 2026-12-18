import { BasePointLogo, type LogoTone } from "@sidi/ui";

/** The Base Point logo for the admin. */
export function Logo({ className, tone = "light" }: { className?: string; tone?: LogoTone }) {
  return <BasePointLogo size={36} tone={tone} className={className} />;
}
