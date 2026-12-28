import type { Metadata, Viewport } from "next";
import { Radio_Canada_Big, Reddit_Mono } from "next/font/google";
import "./globals.css";
import "./box.css";
import "./home.css";
import "./chat.css";
import "./bench.css";
import "./more.css";

const sans = Radio_Canada_Big({ subsets: ["latin"], variable: "--font-sans" });
// For code, file names and times.
const mono = Reddit_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Wayfold",
  description: "Your own AI crew. Ask, research, write and build.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Wayfold", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#dfe5ec" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1115" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
