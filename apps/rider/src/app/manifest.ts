import type { MetadataRoute } from "next";

/** "Add to home screen": opens full screen like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Base Point riders",
    short_name: "S&S Riders",
    description: "Deliveries for Base Point riders.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b0b0c",
    theme_color: "#0b0b0c",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
