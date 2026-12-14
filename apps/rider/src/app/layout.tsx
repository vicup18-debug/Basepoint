import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";
import styles from "./phone.module.css";

export const metadata: Metadata = {
  title: { default: "Sidi & Sons riders", template: "%s · Sidi & Sons riders" },
  description: "Deliveries for Sidi & Sons riders.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
  appleWebApp: { capable: true, title: "S&S Riders", statusBarStyle: "default" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#073b9c",
};

/** A phone-width column: the rider app is used on phones, but still opens on a laptop. */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-NG">
      <body>
        <div className={styles.phone}>{children}</div>
      </body>
    </html>
  );
}
