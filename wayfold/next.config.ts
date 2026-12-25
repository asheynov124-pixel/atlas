import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pictures load only from Wayfold itself. Markdown.tsx shows the rest as links.
  headers: async () => [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: "img-src 'self' data:" }] }],
};

export default nextConfig;
