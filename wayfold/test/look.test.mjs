import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import "./helpers/load.mjs";

const { AGENTS, CREW } = await import("../src/lib/crew.ts");
const { GLYPH, SIDE } = await import("../src/lib/glyphs.ts");
const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

const lum = (hex) => {
  const h = hex.length === 4 ? "#" + [...hex.slice(1)].map((c) => c + c).join("") : hex;
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
};
const contrast = (a, b) => ((x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05))(lum(a), lum(b));
const [light, dark] = [css.slice(0, css.indexOf("@media")), css.slice(css.indexOf("@media"), css.indexOf("*, *::before"))];
const token = (part, name) => part.match(new RegExp(`--${name}: (#[0-9a-f]+)`))[1];
const person = (part, id) => ({ paper: part.match(new RegExp(`\\.c-${id} \\{ --paper: (#\\w+)`))[1], line: part.match(new RegExp(`\\.c-${id} \\{ --paper: #\\w+; --line: (#\\w+)`))[1] });

test("white symbols are easy to see on every crew colour", () => {
  for (const a of CREW) assert.ok(contrast("#ffffff", a.color) >= 4.5, `${AGENTS[a.id].name} ${a.color}`);
});

test("words can be read on everyone's paper, and their line can be seen, by day and by night", () => {
  for (const part of [light, dark]) {
    const [ink, soft, sheet, ground] = ["ink", "soft", "sheet", "ground"].map((t) => token(part, t));
    for (const on of [sheet, ground, token(part, "rail")]) assert.ok(contrast(soft, on) >= 4.5, `soft on ${on}`);
    for (const a of CREW) {
      const { paper, line } = person(part, a.id);
      assert.ok(contrast(ink, paper) >= 7, `ink on ${a.id}`);
      assert.ok(contrast(soft, paper) >= 4.5, `soft on ${a.id}: ${contrast(soft, paper).toFixed(2)}`);
      assert.ok(contrast(line, paper) >= 3, `line on ${a.id}: ${contrast(line, paper).toFixed(2)}`);
      assert.ok(contrast(line, sheet) >= 4.5, `links by ${a.id}`);
    }
  }
});

test("every symbol is one unbroken stroke", () => {
  for (const a of CREW) for (const d of [GLYPH[a.id], SIDE[a.id] ?? GLYPH[a.id]]) assert.equal(d.match(/[Mm]/g).length, 1, a.id);
});
