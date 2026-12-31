import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { SHINE, TOP } from "@/lib/daylight";
import "./globals.css";
import "./light.css";
import "./box.css";
import "./home.css";
import "./chat.css";
import "./bench.css";
import "./more.css";

// Apple devices have their own typeface, which comes first (see globals.css). This is for the others, who fetch it only when it's needed.
const sans = Inter({ subsets: ["latin"], variable: "--font-sans", preload: false });

export const metadata: Metadata = {
  title: "Wayfold",
  description: "Your own AI. Ask, research, write and build.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Wayfold", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: TOP.dawn, // and then whatever the time of day makes it
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={sans.variable} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: SHINE }} />
        {children}
      </body>
    </html>
  );
}
