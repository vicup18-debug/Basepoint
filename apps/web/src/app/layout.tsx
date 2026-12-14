import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";
import { CartProvider } from "@/lib/cart";
import { SavedProvider } from "@/lib/saved";
import { SessionProvider } from "@/lib/session";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";

export const metadata: Metadata = {
  title: {
    default: "Sidi and Sons Supermarket",
    template: "%s | Sidi and Sons",
  },
  description: "Everything you need, under one roof. Groceries and more, delivered to your door or ready for pickup.",
  icons: { icon: "/brand/logo-mark.png" },
};

export const viewport: Viewport = {
  themeColor: "#073b9c",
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
