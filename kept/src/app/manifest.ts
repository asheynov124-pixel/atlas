import type { MetadataRoute } from "next";

/** Installable PWA manifest (§2): standalone display, Kept name and "K" icons. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kept",
    short_name: "Kept",
    description: "Ask anything. Kept will tell you when it changes.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F6F1E7",
    theme_color: "#F6F1E7",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
