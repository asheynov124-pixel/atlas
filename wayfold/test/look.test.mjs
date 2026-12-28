import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import "./helpers/load.mjs";

const { CREW } = await import("../src/lib/crew.ts");
const { GLYPH } = await import("../src/lib/glyphs.ts");
const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

const rgb = (hex) => (hex.length === 4 ? "#" + [...hex.slice(1)].map((c) => c + c).join("") : hex).slice(1).match(/../g).map((x) => parseInt(x, 16) / 255);
const flat = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (c) => c.map(flat).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => ((x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05))(lum(a), lum(b));

// The same mixing the browser does for color-mix(in oklab).
const M1 = [[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]];
const M2 = [[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]];
const B2 = [[1, 0.3963377774, 0.2158037573], [1, -0.1055613458, -0.0638541728], [1, -0.0894841775, -1.291485548]];
const B1 = [[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965], [-0.0041960863, -0.7034186147, 1.707614701]];
const by = (m, v) => m.map((r) => r.reduce((s, x, i) => s + x * v[i], 0));
const lab = (c) => by(M2, by(M1, c.map(flat)).map(Math.cbrt));
const unlab = (v) => by(B1, by(B2, v).map((x) => x ** 3)).map((x) => Math.min(1, Math.max(0, x))).map((x) => (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
const mix = (a, b, n) => ((x, y) => unlab(x.map((v, i) => v * n + y[i] * (1 - n))))(lab(a), lab(b));

const at = css.indexOf("@media (prefers-color-scheme: dark)");
const [light, dark] = [css.slice(0, at), css.slice(at, css.indexOf("*, *::before"))];
const token = (part, name) => rgb(part.match(new RegExp(`--${name}: (#[0-9a-f]+)`))[1]);
const share = (part, name) => Number(part.match(new RegExp(`--${name}: (\\d+)%`))[1]) / 100;

test("everything can be read, by day and by night", () => {
  for (const [name, part] of Object.entries({ light, dark })) {
    const t = (n) => token(part, n);
    for (const on of ["bench", "panel", "quiet"]) {
      assert.ok(contrast(t("ink"), t(on)) >= 7, `${name}: ink on ${on}`);
      assert.ok(contrast(t("soft"), t(on)) >= 4.5, `${name}: soft on ${on}, ${contrast(t("soft"), t(on)).toFixed(2)}`);
    }
    assert.ok(contrast(t("ink"), t("press")) >= 7);
    for (const n of ["bad", "good"]) for (const on of ["panel", `${n}-tint`]) assert.ok(contrast(t(n), t(on)) >= 4.5, `${name}: ${n} on ${on}, ${contrast(t(n), t(on)).toFixed(2)}`);
    for (const n of ["deep-ink", "deep-soft"]) assert.ok(contrast(t(n), t("deep")) >= 4.5, `${name}: ${n}`);
  }
});

test("each person's colour can be read as words, under words, and as a pale ground", () => {
  for (const [name, part] of Object.entries({ light, dark })) {
    for (const a of CREW) {
      const c = rgb(part.match(new RegExp(`\\.c-${a.id} \\{ --c: (#\\w+)`))[1]);
      const tint = mix(c, token(part, "panel"), share(part, "tint-by"));
      const say = `${name} ${a.id}`;
      assert.ok(contrast(token(part, "on"), c) >= 4.5, `${say}: words on it, ${contrast(token(part, "on"), c).toFixed(2)}`);
      assert.ok(contrast(c, token(part, "panel")) >= 4.5, `${say}: on the panel`);
      assert.ok(contrast(c, tint) >= 4.5, `${say}: on its own tint, ${contrast(c, tint).toFixed(2)}`);
      assert.ok(contrast(token(part, "ink"), tint) >= 7, `${say}: ink on the tint`);
      assert.ok(contrast(token(part, "soft"), tint) >= 4.5, `${say}: soft on the tint, ${contrast(token(part, "soft"), tint).toFixed(2)}`);
    }
  }
});

test("everyone has their own symbol", () => {
  assert.equal(new Set(CREW.map((a) => GLYPH[a.id])).size, CREW.length);
});
