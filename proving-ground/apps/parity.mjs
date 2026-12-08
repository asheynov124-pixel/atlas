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
  return { stacks, payouts, hero, villain, dead: pick([0, 0, 300, 1250, int(0, 3000)]) };
}
const ICM_PY = `
import json, math, sys
from icm import call_threshold, equity
def fix(v): return "inf" if isinstance(v, float) and math.isinf(v) else v
out = []
for k in json.load(sys.stdin):
    row = {"equity": equity(k["stacks"], k["payouts"])}
    try:
        row["call"] = {key: fix(v) for key, v in call_threshold(k["stacks"], k["payouts"], k["hero"], k["villain"], k["dead"]).items()}
    except ValueError as e:
        row["error"] = str(e)
    out.append(row)
print(json.dumps(out))`;

const ICM = core("icm-trainer.html");
const icases = Array.from({ length: N }, icmCase);
const ipy = python("wsop-coach", ICM_PY, icases);
const close = (x, y) => (x === "inf" ? y === Infinity : Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x)));
let errors = 0;
icases.forEach((k, i) => {
  const py = ipy[i], fail = (what) => { console.error("ICM MISMATCH on case", i, what, JSON.stringify(k), JSON.stringify(py)); process.exit(1); };
  const eq = ICM.equity(k.stacks, k.payouts);
  if (!eq.every((v, j) => close(py.equity[j], v))) fail("equity " + JSON.stringify(eq));
  let js; try { js = ICM.callThreshold(k.stacks, k.payouts, k.hero, k.villain, k.dead); } catch (e) { js = { error: e.message }; }
  if (py.error || js.error) { if (py.error !== js.error) fail("error " + JSON.stringify(js)); errors++; return; }
  for (const key of Object.keys(py.call)) if (!close(py.call[key], js[key])) fail(`${key}: js ${js[key]}`);
});
console.log(`icm: ${N} random spots agree (${errors} with nothing to play for)`);
