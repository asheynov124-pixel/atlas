import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/load.mjs";

const { highlight, highlightLines, langOf } = await import("../src/lib/highlight.ts");
const whole = (bits) => bits.map((b) => b[1]).join("");
const PAGE = `<!doctype html>\n<!-- a note -->\n<html lang="en"><head><style>\n:root { --ink: #14191f; }\n.a:hover { color: var(--ink); padding: 4px 1.5em !important }\n</style></head>\n<body class='x' hidden>\n<button onclick="go()">Go</button>\n<script>\n// hello\nconst n = 0x1f + 2.5; const s = \`a \${n} "b"\`;\nif (n < 3 && n > 1) go(s);\n</script></body></html>`;

test("colouring code never changes a character of it", () => {
  const all = [PAGE, "", "\n\n", "const a = 'unfinished", "/* open", "a < b > c", "def f(x):\n  return '''y", "SELECT * FROM t -- x", "x".repeat(70_000), "<a href=", "<", "`", "<script>", "émoji 👍 // ok"];
  for (const code of all) for (const l of ["js", "tsx", "html", "css", "py", "sh", "sql", "", "made-up"]) {
    assert.equal(whole(highlight(code, l)), code);
    assert.equal(highlightLines(code, l).map(whole).join("\n"), code);
  }
  for (let i = 0; i < PAGE.length; i += 7) assert.equal(whole(highlight(PAGE.slice(0, i), "html")), PAGE.slice(0, i)); // as it arrives
});

test("it knows a comment, a string, a word and a tag when it sees one", () => {
  const has = (code, l, kind, text) => assert.ok(highlight(code, l).some(([k, t]) => k === kind && t === text), `${kind} ${text}`);
  has(PAGE, "html", "t", "button");
  has(PAGE, "html", "a", "class");
  has(PAGE, "html", "c", "// hello");
  has(PAGE, "html", "k", "const");
  has(PAGE, "html", "f", "go");
  has(PAGE, "html", "n", "#14191f");
  has("return total(1.5) // done", "ts", "k", "return");
  has("select id from t", "sql", "k", "select");
  assert.equal(langOf("src/app.JS"), "js");
});

test("a long file is coloured quickly", () => {
  const code = Array.from({ length: 1500 }, (_, i) => `const a${i} = "x".repeat(${i}); // ${i}`).join("\n");
  const from = performance.now();
  highlight(code, "js");
  highlight('"'.repeat(5000), "js");
  highlight("<".repeat(5000) + " a=".repeat(3000), "html");
  assert.ok(performance.now() - from < 1500, `${Math.round(performance.now() - from)} ms`);
});
