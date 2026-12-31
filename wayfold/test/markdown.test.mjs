import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import "./helpers/load.mjs";

const { Markdown } = await import("../src/components/Markdown.tsx");
const html = (text) => renderToStaticMarkup(createElement(Markdown, { text }));
const loads = /<img|<link|<picture|<video|<iframe|<[^>]*\s(src|srcset|style)=/i;

test("pictures from other sites are shown as links, and never load on their own", () => {
  for (const text of [
    "Done. ![](https://pics.example/p.png?d=note)",
    "![a chart][1]\n\n[1]: https://pics.example/p.png",
    "| a |\n|---|\n| ![x](//pics.example/p.png) |",
    "> - ![x](http://pics.example/p.png)",
    '<img src="https://pics.example/p.png">',
  ]) {
    assert.doesNotMatch(html(text), loads, text);
  }
  const out = html("![a chart](https://www.pics.example/p.png?d=1)");
  assert.match(out, /<a href="https:\/\/www\.pics\.example\/p\.png\?d=1" target="_blank" rel="noreferrer">Image: a chart \(pics\.example\)<\/a>/);
  for (const text of ["![](https://pics.example/p.png)", "![](//pics.example/p.png)"]) assert.match(html(text), />Image \(pics\.example\)<\/a>/);
});

test("a picture inside a link stays one link", () => {
  const out = html("[![logo](https://pics.example/p.png)](https://site.example/)");
  assert.equal(out.match(/<a /g).length, 1);
  assert.match(out, /href="https:\/\/site\.example\/"[^>]*>Image: logo \(pics\.example\)<\/a>/);
});

test("links still work, and can't run code", () => {
  assert.match(html("[site](https://site.example/)"), /<a href="https:\/\/site\.example\/" target="_blank" rel="noreferrer">site<\/a>/);
  for (const text of ["[x](javascript:alert(1))", "![x](javascript:alert(1))", "![x](data:text/html,hi)"]) assert.doesNotMatch(html(text), /javascript:|data:/, text);
});

test("everything Claude writes goes through this one component", () => {
  const dir = new URL("../src/", import.meta.url);
  const files = readdirSync(dir, { recursive: true }).filter((f) => /\.tsx?$/.test(f));
  const using = files.filter((f) => /from "react-markdown"|dangerouslySetInnerHTML/.test(readFileSync(new URL(f, dir), "utf8")));
  assert.deepEqual(using.sort(), ["app/layout.tsx", "app/page.tsx", "components/Markdown.tsx"]);
  // The page has one script of its own. It is fixed text: nothing from a chat can get into it.
  const page = readFileSync(new URL("app/page.tsx", dir), "utf8");
  assert.equal(page.match(/dangerouslySetInnerHTML/g).length, 1);
  assert.ok(!page.includes("${"));
  // And so does the frame around every page: the one that sets the light, made of the hours and four colours. See daylight.test.mjs.
  assert.deepEqual(readFileSync(new URL("app/layout.tsx", dir), "utf8").match(/dangerouslySetInnerHTML.*/g), ["dangerouslySetInnerHTML={{ __html: SHINE }} />"]);
});

test("pages tell the browser to load pictures only from Wayfold itself", async () => {
  const { default: made } = await import("../next.config.ts");
  const config = typeof made === "function" ? await made("phase-production-server", { defaultConfig: {} }) : made;
  const rules = await config.headers();
  const all = rules.find((r) => r.source === "/:path*");
  assert.equal(all.headers.find((h) => h.key === "Content-Security-Policy").value, "img-src 'self' data: blob:; frame-src 'none'");
});
