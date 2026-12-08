// Renders Kept's "K" monogram icons (accent on paper, serif) into public/. Run: node scripts/make-icons.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Playwright is pre-installed globally in the build container; load it through require so NODE_PATH applies.
const { chromium } = createRequire(import.meta.url)("playwright");

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public");
mkdirSync(out, { recursive: true });

const PAPER = "#F6F1E7";
const ACCENT = "#8A5A2B";

function html(size, { maskable = false } = {}) {
  // Maskable icons keep the glyph inside the central 80% safe zone.
  const glyph = Math.round(size * (maskable ? 0.5 : 0.66));
  return `<!doctype html><html><body style="margin:0">
  <div style="width:${size}px;height:${size}px;background:${PAPER};display:flex;align-items:center;justify-content:center;">
    <span style="font-family:'New York','Liberation Serif','FreeSerif',Georgia,serif;font-size:${glyph}px;line-height:1;color:${ACCENT};transform:translateY(${Math.round(glyph * 0.02)}px)">K</span>
  </div></body></html>`;
}

const targets = [
  ["icon-192.png", 192, {}],
  ["icon-512.png", 512, {}],
  ["icon-maskable-512.png", 512, { maskable: true }],
  ["apple-touch-icon.png", 180, {}],
  ["favicon-32.png", 32, {}],
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [name, size, opts] of targets) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(html(size, opts));
  await page.screenshot({ path: join(out, name), clip: { x: 0, y: 0, width: size, height: size } });
  console.log("wrote", name);
}
await browser.close();
