import Image from "next/image";

/** "Logo / Horizontal" from the design (interim artwork, same files as the storefront). */
export function Logo({ className }: { className?: string }) {
  return (
    <Image
      src="/brand/logo-horizontal.png"
      alt="Sidi and Sons Supermarket"
      width={206}
      height={36}
      priority
      className={className}
      style={{ display: "block", height: "auto" }}
    />
  );
}
