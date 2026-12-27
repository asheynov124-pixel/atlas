import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  // Pictures load only from Wayfold itself. Markdown.tsx shows the rest as links.
  // Apps run in a frame made from text in the chat (lib/apps.ts), which mustn't go anywhere else.
  headers: async () => [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: "img-src 'self' data: blob:; frame-src 'none'" }] }],
};

export default withWorkflow(nextConfig);
