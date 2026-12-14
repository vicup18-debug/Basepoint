import { VendorShell } from "@/components/Shell";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <VendorShell>{children}</VendorShell>;
}
