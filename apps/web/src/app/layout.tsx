import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "./globals.css";
import { CartProvider } from "@/lib/cart";
import { SavedProvider } from "@/lib/saved";
import { SessionProvider } from "@/lib/session";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";

export const metadata: Metadata = {
  title: {
    default: "Base Point",
    template: "%s | Base Point",
  },
  description: "Everyday goods, a solid start. Delivered to your door or ready for pickup.",
};

export const viewport: Viewport = {
  themeColor: "#0b0b0c",
  width: "device-width",
  initialScale: 1,
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const me = await safely(serverApi.me());
  return (
    <html lang="en-NG">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <SessionProvider initialShopper={me?.shopper ?? null}>
          <CartProvider>
            <SavedProvider>{children}</SavedProvider>
          </CartProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
