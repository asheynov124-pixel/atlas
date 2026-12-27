import type { Metadata, Viewport } from "next";
import { Newsreader, Overpass } from "next/font/google";
import "./globals.css";

const overpass = Overpass({ subsets: ["latin"], variable: "--font" });
// The crew's own words
const newsreader = Newsreader({ subsets: ["latin"], weight: "400", style: "italic", variable: "--voice" });

export const metadata: Metadata = {
  title: "Wayfold",
  description: "Your own AI crew, on a map.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Wayfold", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0f2231" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${overpass.variable} ${newsreader.variable}`}>
      <body>{children}</body>
    </html>
  );
}
