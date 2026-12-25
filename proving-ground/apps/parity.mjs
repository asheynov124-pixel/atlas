// Checks that the two browser apps compute exactly what the Python tools compute.
// Run from anywhere:  node proving-ground/apps/parity.mjs   (needs python3 on the PATH)
// It pulls the <script id="core"> block out of each page, runs thousands of random cases through
// it and through the Python module, and fails on the first disagreement.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const N = Number(process.env.PARITY_CASES || 3000);

function core(page) {
  const html = readFileSync(join(HERE, page), "utf8");
  const m = html.match(/<script id="core">([\s\S]*?)<\/script>/);
  if (!m) throw new Error(`no <script id="core"> in ${page}`);
  const sandbox = { module: { exports: {} } };
  vm.runInNewContext(m[1], sandbox);
  return sandbox.module.exports;
}

function python(folder, code, cases) {
  const r = spawnSync(process.env.PYTHON || "python3", ["-c", code], {
    cwd: join(HERE, "..", folder), input: JSON.stringify(cases), encoding: "utf8", maxBuffer: 1 << 28,
  });
  if (r.status !== 0) throw new Error(`python failed:\n${r.stderr}`);
  return JSON.parse(r.stdout);
}

let seed = 20261207;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[Math.floor(rnd() * a.length)];
const maybe = (p, v) => (rnd() < p ? v : undefined);
const clean = (o) => JSON.parse(JSON.stringify(o)); // drops undefined keys, as JSON would
const pad = (n) => String(n).padStart(2, "0");

// ---------------------------------------------------------------- Trade Governor
function govCase() {
  const SYMS = ["VTI", "AAPL", "MSFT", "TSLA", "ACME", "NVDA"];
  const day = int(1, 28), h = int(6, 18), mi = int(0, 59);
  const asOf = `2026-12-${pad(day)}T${pad(h)}:${pad(mi)}:${pad(int(0, 59))}`;
  const date = (off) => { const d = new Date(Date.UTC(2026, 11, day + off)); return d.toISOString().slice(0, 10); };
  const equity = pick([30000, 52000.5, int(1000, 100000)]);
  const positions = {};
  for (const s of SYMS) if (rnd() < 0.4) positions[s] = clean({
    qty: pick([5, 10, int(1, 60), 2.5]), price: int(1000, 50000) / 100,
    cost_basis: maybe(0.8, int(1000, 50000) / 100), funds_settle_on: maybe(0.3, date(int(-3, 3))),
  });
  const c = clean({
    max_order_pct: pick([null, 5, 2.5, int(1, 20), undefined]), max_position_pct: pick([null, 10, int(5, 30)]),
    max_daily_loss_pct: pick([null, 1, 2, 3.5]), max_orders_per_day: pick([null, int(0, 8)]),
    cooldown_after_loss_minutes: pick([null, 0, 15, 30, 45, 2.5]),
    require_limit_orders: pick([true, false, undefined]), allow_short: pick([true, false, undefined]),
    allow_options: pick([true, false]), cash_account: pick([true, false, undefined]),
    wash_sale_guard: pick([true, false, undefined]),
    trading_window: pick([null, { start: "09:45", end: "15:45" }, { start: "09:30", end: "16:00" }, {}]),
    allowed_symbols: pick([[], ["VTI", "AAPL"], ["msft", "tsla", "vti"], undefined, null]),
    restricted_symbols: pick([[], ["ACME"], ["acme", "NVDA"], undefined]),
  });
  const a = clean({
    as_of: asOf, equity, start_of_day_equity: maybe(0.8, Math.round(equity * (1 + (rnd() - 0.5) / 10) * 100) / 100),
    settled_cash: int(0, 20000), unsettled_cash: maybe(0.8, int(0, 5000)), orders_today: maybe(0.9, int(0, 9)),
    last_loss_closed_at: pick([undefined, "", `2026-12-${pad(day)}T${pad(Math.max(0, h - 1))}:${pad(int(0, 59))}:00`, asOf]),
    positions, recent_loss_sales: Array.from({ length: int(0, 2) }, () => clean({ symbol: pick(SYMS).toLowerCase(), date: date(-int(0, 45)), loss: maybe(0.9, int(10, 2000)) })),
    recent_buys: Array.from({ length: int(0, 2) }, () => clean({ symbol: pick(SYMS), date: date(-int(0, 40)), account: maybe(0.5, pick(["taxable", "ira"])) })),
  });
  const o = clean({
    symbol: pick([...SYMS, " vti ", "nvda", "", undefined]), side: pick(["buy", "buy", "sell", "sell", "sell_short", "SELL", "hold"]),
    qty: pick([int(1, 60), 2.5, 0, -1, 1, undefined]), limit_price: maybe(0.8, pick([int(1000, 50000) / 100, 300, 180, 100.5])),
    account: maybe(0.5, pick(["taxable", "ira", "Roth_IRA", "401k"])), instrument: maybe(0.3, pick(["stock", "option", "future"])),
    est_price: maybe(0.2, int(100, 900)),
  });
  return [o, c, a];
}

const GOV_PY = `
import json, sys
from governor import check
print(json.dumps([check(o, c, a).to_dict() for o, c, a in json.load(sys.stdin)]))`;

const Gov = core("trade-governor.html");
const gcases = Array.from({ length: N }, govCase);
const gpy = python("schwab-copilot", GOV_PY, gcases);
let decisions = { APPROVE: 0, BLOCK: 0 }, rulesSeen = new Set();
gcases.forEach(([o, c, a], i) => {
  const js = Gov.check(clean(o), c, a), py = gpy[i];
  const strip = (v) => JSON.stringify({ decision: v.decision, findings: v.findings });
  if (strip(js) !== strip(py)) {
    console.error("GOVERNOR MISMATCH on case", i, JSON.stringify({ o, c, a }, null, 1));
    console.error("python:", strip(py)); console.error("js:    ", strip(js));
    process.exit(1);
  }
  decisions[py.decision]++; py.findings.forEach((f) => rulesSeen.add(f.rule));
});
console.log(`governor: ${N} random orders agree (${decisions.APPROVE} approve, ${decisions.BLOCK} block; ${rulesSeen.size} rules exercised)`);
if (rulesSeen.size < 17) { console.error("too few rules exercised:", [...rulesSeen].sort().join(", ")); process.exit(1); }

// ---------------------------------------------------------------- ICM
function icmCase() {
  const n = int(2, 8), stacks = Array.from({ length: n }, () => int(1, 120) * 100);
  const paid = int(1, n), payouts = Array.from({ length: paid }, () => int(1, 100)).sort((x, y) => y - x);
  if (rnd() < 0.1) payouts.fill(25);
  const hero = int(0, n - 1); let villain = int(0, n - 1); if (villain === hero) villain = (hero + 1) % n;
  if (rnd() < 0.2) stacks[pick([int(0, n - 1), hero, villain])] = 0;
  if (rnd() < 0.05) payouts.reverse();
  return { stacks, payouts, hero, villain, dead: pick([0, 0, 300, 1250, int(0, 3000)]), posted: pick([0, 0, 100, 1000, int(0, 3000)]) };
}
const spotOf = (o) => ({ stacks: [9000, 20000, 7500, 12000], payouts: [50, 30, 20], hero: 0, villain: 1, dead: 500, posted: 1000, ...o });
const FIXED = [
  {}, { dead: -1 }, { posted: -1 }, { posted: 20000 }, { stacks: [0, 0, 0, 0] }, { stacks: [9000, -1, 7500, 12000] },
  { payouts: [] }, { payouts: [0, 0] }, { payouts: [50, -30] }, { payouts: [400, 0, 247, 0] }, { payouts: [50, 30, 20, 0] },
  { hero: 1 }, { stacks: Array(14).fill(5000) }, { stacks: Array(15).fill(5000) },
  { stacks: [...Array(14).fill(5000), 0, 0] },
].map(spotOf);
// The same typed lists, read by both.
const TYPED = [
  "50,30,20", "50, 30, 20", "50;30;20", "50 30 20", " 50, 30,20, ", "", " , ", "1e3, 5.5, .5", "500,300,200", "5000,300, 200",
  "400,000, 247,000", "1,500, 900, 600", "900,500, 400,300, 200,100", "1,500; 900; 600", "1,500 900", "900 500, 400 300",
  "400,000,247,000", "400,000", "500 300 200,", "1,234.50, 900", "$400", "50, x", "-5", "nan", "0x10", "50%",
  "900  500, 400  300", "900 500  400 300", "900 500\t400 300", "500  300  200", "500\t300\t200", "500,300, 200",
  ...["\u00a0", "\u202f", "\u2009"].flatMap((s) => [`900${s}500, 400${s}300`, `900${s}500 400${s}300`, `900${s}500`, `5000,${s}300,${s}200`]),
];
const ICM_PY = `
import json, math, sys
from icm import _nums, call_threshold, equity
def fix(v): return "inf" if isinstance(v, float) and math.isinf(v) else v
def attempt(f, *a):
    try: return f(*a)
    except ValueError as e: return str(e)
given = json.load(sys.stdin)
out = []
for k in given["spots"]:
    row = {"equity": attempt(equity, k["stacks"], k["payouts"])}
    try:
        row["call"] = {key: fix(v) for key, v in call_threshold(k["stacks"], k["payouts"], k["hero"], k["villain"], k["dead"], k["posted"]).items()}
    except ValueError as e:
        row["error"] = str(e)
    out.append(row)
print(json.dumps({"spots": out, "typed": [attempt(_nums, x) for x in given["typed"]]}))`;

const ICM = core("icm-trainer.html");
const attempt = (f, ...a) => { try { return f(...a); } catch (e) { return e.message; } };
const icases = [...FIXED, ...Array.from({ length: N }, icmCase)];
const { spots: ipy, typed } = python("wsop-coach", ICM_PY, { spots: icases, typed: TYPED });
TYPED.forEach((x, i) => {
  const js = JSON.stringify(attempt(ICM.nums, x)), py = JSON.stringify(typed[i]);
  if (js !== JSON.stringify(JSON.parse(py))) { console.error("ICM MISMATCH reading", JSON.stringify(x), "python:", py, "js:", js); process.exit(1); }
});
const close = (x, y) => (x === "inf" ? y === Infinity : Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x)));
const refused = new Set(); let errors = 0;
icases.forEach((k, i) => {
  const py = ipy[i], fail = (what) => { console.error("ICM MISMATCH on case", i, what, JSON.stringify(k), JSON.stringify(py)); process.exit(1); };
  const eq = attempt(ICM.equity, k.stacks, k.payouts);
  if (typeof eq === "string" || typeof py.equity === "string" ? eq !== py.equity : !eq.every((v, j) => close(py.equity[j], v))) fail("equity " + JSON.stringify(eq));
  let js; try { js = ICM.callThreshold(k.stacks, k.payouts, k.hero, k.villain, k.dead, k.posted); } catch (e) { js = { error: e.message }; }
  if (py.error || js.error) { if (py.error !== js.error) fail("error " + JSON.stringify(js)); errors++; refused.add(py.error); return; }
  for (const key of Object.keys(py.call)) if (!close(py.call[key], js[key])) fail(`${key}: js ${js[key]}`);
});
if (refused.size < 11) { console.error("too few refusals exercised:", [...refused].sort().join("; ")); process.exit(1); }
console.log(`icm: ${icases.length} spots and ${TYPED.length} typed lists agree (${errors} spots refused, for ${refused.size} reasons)`);

// The page around the core: type into a stand-in document, read what it shows.
function trainer(saved) {
  const html = readFileSync(join(HERE, "icm-trainer.html"), "utf8"), els = {}, kept = { "icm.state": JSON.stringify(saved) };
  const el = (id) => (els[id] ||= { id, text: "", get value() { return this.text; }, set value(v) { this.text = v; this.validity.badInput = false; }, innerHTML: "", textContent: "", style: {}, dataset: {}, validity: { badInput: false }, on: {}, addEventListener(type, f) { this.on[type] = f; } });
  const box = { document: { getElementById: el, querySelector: el, querySelectorAll: () => [] }, localStorage: { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } } };
  box.window = box;
  vm.createContext(box);
  for (const m of html.matchAll(/<script(?: id="core")?>([\s\S]*?)<\/script>/g)) vm.runInContext(m[1], box);
  return {
    el, type(id, value, badInput = false) { const e = el(id); e.value = value; e.validity.badInput = badInput; e.on.input({ target: e }); },
    big: () => (el("result").innerHTML.match(/class="big">([^<]*)</) || [])[1] ?? "refused",
  };
}
const expect = (what, got, want) => { if (got !== want) { console.error(`ICM PAGE: ${what}: expected ${want}, got ${got}`); process.exit(1); } };
const page = trainer({ chips: [9000, 20000, 7500, 12000], pay: "50, 30, 20", hero: 0, vill: 1, dead: 500 }); // saved before `posted` existed
expect("a spot with no chips posted", page.big(), "66.9%");
page.type("posted", "1000"); expect("a big blind posted", page.big(), "63.6%");
page.type("posted", "", true); expect("posted chips that are not a number", page.big(), "refused");
page.type("posted", ""); page.type("dead", "", true); expect("dead money that is not a number", page.big(), "refused");
page.type("dead", "-5"); expect("negative dead money", page.big(), "refused");
page.type("dead", "500"); expect("fields put right", page.big(), "66.9%");
for (const pay of ["400,000, 247,000, 178,000", "900,500, 400,300, 200,100", "900\u00a0500, 400\u00a0300, 200\u00a0100", "1, 500, 900", "50, x", "", "0, 0"]) {
  page.type("pay", pay); expect(`payouts typed as "${pay}"`, page.big(), "refused");
  expect(`prize equity for "${pay}"`, page.el("eqrows").innerHTML, "");
}
page.type("pay", "400000, 247000, 178000"); expect("the payouts are read back", page.el("result").innerHTML.includes("1st 400,000 · 2nd 247,000 · 3rd 178,000"), true);
expect("prize equity comes back", page.el("eqrows").innerHTML.includes("<tr>"), true);
for (let i = 0; i < 20; i++) page.el("add").on.click();
expect("the page takes as many players as the model", page.el("seats").innerHTML.split("<tr>").length - 1, 14);
expect("and says so there", page.el("addnote").textContent.includes("14 players is the most"), true);
expect("and prices them", page.big() !== "refused", true);
for (const id of ["posted", "dead"]) {
  const p = trainer({ chips: [9000, 20000, 7500, 12000], pay: "50, 30, 20", hero: 0, vill: 1, dead: 0 }), fresh = p.big();
  p.type(id, "", true); p.el("add").on.click();
  expect(`a refused ${id} entry after the seats are redrawn`, p.big(), "refused");
  expect(`and it is still in its box to be put right`, p.el(id).validity.badInput, true);
  p.el("presets").on.click({ target: { closest: () => ({ dataset: { p: 0 } }) } });
  expect(`a preset clears a refused ${id} entry`, p.big() === "72.1%" && !p.el(id).validity.badInput && fresh !== "refused", true);
}
console.log("icm page: refuses what it cannot read, and passes every field to the model");
