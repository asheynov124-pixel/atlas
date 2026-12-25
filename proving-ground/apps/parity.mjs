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
// JSON has no NaN, so odd numbers travel as marked text and both sides turn them back.
const ODD = { "@nan": NaN, "@inf": Infinity, "@-inf": -Infinity };
const revive = (v) => typeof v === "string" && v in ODD ? ODD[v] : Array.isArray(v) ? v.map(revive)
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)])) : v;
const JUNK = [null, "", " ", "5", "5%", "30,000", "x", "VTI", "\u0410CME", true, false, 0, -1, 0.5, 1e-7, 1e9, 1e10, 1e300,
  "@nan", "@inf", "@-inf", [], {}, [null], { qty: 1 }, "2026-02-31", "2026-12-07", "2026-12-07T10:15:00Z", "09:45", "a note that is far too long to repeat back in a reason"];
const SYMS = ["VTI", "AAPL", "MSFT", "TSLA", "ACME", "NVDA", "BRK.B"];
const SPELLED = [" vti ", "nvda", "brk/b", "BRK-B", "brk b", "", undefined, "$ACME", "NYSE:ACME", "ACME  270115C00050000", "VTI270115C00300000", ".TSLA270115C400", "ACME1"];
const NAMES = ["taxable", "ira", "Roth_IRA", "401(k)", "Individual", "fidelity", null];
const LEGACY = ["allow_short", "allow_options"];

function govCase() {
  // Most cases fall on a trading morning, so the later rules are reached; the rest fall anywhere.
  const any = rnd() < 0.25, year = any ? pick([2026, 2027, 2028, 2028, 2031]) : 2026, month = any ? int(1, 12) : 12;
  const day = any ? int(1, 28) : pick([7, 8, 9, 10, 11]), h = any ? int(6, 18) : int(10, 14), mi = int(0, 59);
  const at = Date.UTC(year, month - 1, day, h, mi, int(0, 59));
  const iso = (ms) => new Date(ms).toISOString().slice(0, 19), date = (off) => iso(at + off * 864e5).slice(0, 10);
  const zoned = (s) => pick([s, s, s, s, s + pick(["Z", "-05:00", "-0400", "+01:00", ".250", ".5Z"])]);
  const taken = at - pick([0, 0, 60, 300, 899, 900, 901, 3600, 86400, -30, -61]) * 1000;
  const equity = pick([30000, 52000.5, int(1000, 100000)]);
  const positions = {};
  for (const s of SYMS) if (rnd() < 0.4) positions[pick([s, s, s, s.toLowerCase()])] = clean({
    qty: pick([5, 10, int(1, 60), 2.5, -5, int(-60, -1)]), price: maybe(0.9, int(1000, 50000) / 100),
    cost_basis: maybe(0.8, int(1000, 50000) / 100), funds_settle_on: maybe(0.3, date(int(-3, 3))),
  });
  const c = clean({
    max_order_pct: pick([null, 5, 2.5, int(1, 20), 80]), max_position_pct: pick([null, 10, int(5, 30), 90]),
    max_daily_loss_pct: pick([null, 1, 2, 3.5]), max_orders_per_day: pick([null, int(0, 8)]),
    cooldown_after_loss_minutes: pick([null, 0, 15, 30, 45, 2.5]), max_account_age_minutes: pick([null, 15, 15, 60, undefined]),
    require_limit_orders: pick([true, false, null]), cash_account: pick([true, true, false, null]),
    wash_sale_guard: pick([true, true, false, null]),
    trading_window: pick([null, { start: "09:45", end: "15:45" }, { start: "09:30", end: "16:00:00" }]),
    allowed_symbols: pick([[], [], [], ["VTI", "AAPL"], ["msft", "tsla", "vti"], null]),
    restricted_symbols: pick([[], ["ACME"], ["acme", "NVDA"], ["brk/b"], null]),
    allow_short: maybe(0.1, rnd() < 0.5), allow_options: maybe(0.1, rnd() < 0.5), _note: maybe(0.1, "x"),
  });
  const rows = (n, make) => Array.from({ length: int(0, n) }, () => clean(make()));
  const placed = () => ({ symbol: pick(SYMS), side: pick(["buy", "buy", "sell", "sell_short"]), qty: int(1, 5), limit_price: maybe(0.95, int(1000, 30000) / 100), account: maybe(0.3, "ira") });
  const a = clean({
    as_of: zoned(iso(taken)), equity, start_of_day_equity: Math.round(equity * (1 + (rnd() - 0.6) / 20) * 100) / 100,
    day_low_equity: maybe(0.1, Math.round(equity * 0.97)), loss_stop_hit_on: maybe(0.1, date(pick([0, -1]))),
    settled_cash: int(-500, 30000), unsettled_cash: int(0, 5000), orders_today: int(0, 7),
    last_loss_closed_at: pick([null, "", zoned(iso(at - int(-5, 90) * 60000)), iso(at)]),
    positions, pending_orders: maybe(0.3, rows(2, placed)),
    recent_loss_sales: rows(2, () => ({ symbol: pick(SYMS).toLowerCase(), date: date(-int(0, 45)), loss: maybe(0.9, int(10, 2000)) })),
    recent_buys: rows(3, () => ({ symbol: pick(SYMS), date: zoned(date(-int(0, 40)) + "T12:00"), account: maybe(0.7, pick(NAMES)) })),
  });
  const o = clean({
    symbol: rnd() < 0.85 ? pick([...SYMS, ...Object.keys(positions)]) : pick(SPELLED), side: pick(["buy", "buy", "sell", "sell", "SELL ", "sell_short"]),
    qty: pick([int(1, 8), int(1, 60), 2.5, 1, 5]), limit_price: maybe(0.85, pick([int(1000, 50000) / 100, 300, 180, 100.5])),
    account: maybe(0.5, pick(NAMES)), instrument: maybe(0.2, pick(["stock", "stock", "option"])), est_price: maybe(0.1, int(100, 900)),
    order_type: maybe(0.1, pick(["limit", "market"])), thesis: maybe(0.1, "cheap"),
  });
  // A third of the cases are then damaged in one or two places: a value swapped for junk, a field
  // left out, or a name misspelled, anywhere in the three inputs.
  const all = [o, c, a], damage = rnd() < 0.33 ? int(1, 2) : 0;
  for (let i = 0; i < damage; i++) {
    let into = pick(all.filter((x) => x && typeof x === "object")), key;
    if (rnd() < 0.04) { all[all.indexOf(into)] = pick(JUNK); continue; }
    for (let deeper = true; deeper;) {
      const keys = Object.keys(into); key = pick(keys);
      deeper = key !== undefined && into[key] && typeof into[key] === "object" && Object.keys(into[key]).length && rnd() < 0.6;
      if (deeper) into = into[key];
    }
    if (key === undefined) continue;
    const how = Array.isArray(into) ? 0 : rnd();
    if (how < 0.6) into[key] = clean(pick(JUNK));
    else { const v = into[key]; delete into[key]; if (how > 0.8) into[key + "s"] = v; }
  }
  return [...all, rnd() < 0.02 ? pick(JUNK.filter((x) => x !== null)) : zoned(iso(at))];
}

const GOV_PY = `
import json, sys
from governor import check, loss_stop_hit
odd = {"@nan": float("nan"), "@inf": float("inf"), "@-inf": float("-inf")}
def revive(v):
    if isinstance(v, dict): return {k: revive(x) for k, x in v.items()}
    if isinstance(v, list): return [revive(x) for x in v]
    return odd.get(v, v) if isinstance(v, str) else v
out = []
for case in json.load(sys.stdin):
    o, c, a, now = revive(case)
    v = check(o, c, a, now).to_dict()
    out.append({"decision": v["decision"], "findings": v["findings"], "stop": loss_stop_hit(c, a, now)})
print(json.dumps(out))`;

const Gov = core("trade-governor.html");
const gcases = Array.from({ length: N }, govCase);
const gpy = python("schwab-copilot", GOV_PY, gcases);
let decisions = { APPROVE: 0, BLOCK: 0 }, rulesSeen = new Set();
gcases.forEach((kase, i) => {
  const [o, c, a, now] = revive(kase), v = Gov.check(o, c, a, now), py = JSON.stringify(gpy[i]);
  const js = JSON.stringify({ decision: v.decision, findings: v.findings, stop: Gov.lossStopHit(c, a, now) });
  if (js !== py) {
    console.error("GOVERNOR MISMATCH on case", i, JSON.stringify(kase, null, 1));
    console.error("python:", py); console.error("js:    ", js);
    process.exit(1);
  }
  decisions[v.decision]++; v.findings.forEach((f) => rulesSeen.add(f.level + " " + f.rule));
});
console.log(`governor: ${N} random orders agree (${decisions.APPROVE} approve, ${decisions.BLOCK} block; ${rulesSeen.size} kinds of finding)`);
const EVERY = ["account-age", "account-type", "daily-loss-stop", "trading-window", "well-formed"].flatMap((r) => ["BLOCK " + r, "WARN " + r]).concat(
  ["restricted-list", "universe", "instrument", "no-shorts", "limit-orders-only", "order-size", "position-size", "tilt-cooldown", "order-count", "buying-power", "good-faith", "wash-sale-ira"].map((r) => "BLOCK " + r),
  ["old-setting", "restricted-list", "good-faith", "wash-sale", "wash-sale-ira", "wash-sale-reminder"].map((r) => "WARN " + r));
const unseen = EVERY.filter((r) => !rulesSeen.has(r));
if (unseen.length || decisions.APPROVE < N / 20) { console.error("not exercised:", unseen.join(", ") || "too few approvals"); process.exit(1); }

// The page's own bookkeeping, which the command line has no copy of.
const example = (name) => JSON.parse(readFileSync(join(HERE, "../schwab-copilot", name + ".example.json"), "utf8"));
const RULES = example("constitution"), ACCOUNT = example("account"), NOW = "2026-12-07T10:20:00";
const same = (x, y, what) => { if (JSON.stringify(x) !== JSON.stringify(y)) { console.error("PAGE:", what, "\n got ", JSON.stringify(x), "\n want", JSON.stringify(y)); process.exit(1); } bookkeeping++; };
const blocks = (o, a, c = RULES, now = NOW) => Gov.check(o, c, a, now).findings.filter((f) => f.level === "BLOCK").map((f) => f.rule);
const VTI = (side, qty) => ({ symbol: "VTI", side, qty, limit_price: 300, account: "taxable", instrument: "stock" });
let bookkeeping = 0;

{ // Loading rules: only a complete, readable set replaces what is there.
  same(Gov.loadRules(JSON.stringify(RULES)).value, RULES, "good rules load as they are, notes included");
  for (const bad of ["", "  \n", "{", "null", "[]", "{}", "5", JSON.stringify(ACCOUNT), JSON.stringify({ ...RULES, max_order_pct: "5%" }), JSON.stringify({ ...RULES, max_order_percent: 5 })])
    same([typeof Gov.loadRules(bad).error, Gov.loadRules(bad).value], ["string", undefined], "rules refused: " + bad.slice(0, 20));
  same(/max_order_pct/.test(Gov.loadRules(JSON.stringify({ ...RULES, max_order_pct: "5%" })).error), true, "the refusal names the field");
}
{ // Loading an account: damaged files are refused, unfinished ones load and stay blocked.
  const load = (a) => Gov.loadAccount(typeof a === "string" ? a : JSON.stringify(a), NOW);
  same(blocks(VTI("buy", 1), load(ACCOUNT).value), [], "the example loads and works");
  for (const bad of ["", "{", "null", "[]", "{}", JSON.stringify(RULES), { ...ACCOUNT, equity: "30,000" }, { ...ACCOUNT, as_of: "soon" }, { ...ACCOUNT, recent_loss_sales: [{ symbol: "TSLA", loss: 5 }] }, { ...ACCOUNT, positions: null }])
    same(typeof load(bad).error, "string", "account refused: " + JSON.stringify(bad).slice(0, 30));
  const copied = load({ ...ACCOUNT, as_of: "" });
  same([copied.error, blocks(VTI("buy", 1), copied.value), blocks(VTI("sell", 5), copied.value)], [undefined, ["well-formed"], []], "an unconfirmed copy loads, blocks buys, lets sells go");
  same(load({ ...ACCOUNT, as_of: "2026-12-07T15:15:00Z", last_loss_closed_at: "2026-12-07T15:00:00Z" }).value.last_loss_closed_at, "2026-12-07T10:00:00", "times are stored as New York time");
}
{ // Loading a journal: one entry, many lines or a list; never less than was there.
  const line = (n) => ({ logged_for: "2026-12-0" + n, decision: "BLOCK", order: { symbol: "VTI" }, findings: [] }), kept = [line(3)];
  same(Gov.loadJournal(JSON.stringify(line(4)), kept).value.length, 2, "a single entry is added");
  same(Gov.loadJournal([line(5), line(3), line(4)].map((j) => JSON.stringify(j)).join("\n"), kept).value.map((j) => j.logged_for), ["2026-12-03", "2026-12-04", "2026-12-05"], "lines merge in order, without doubles");
  same(Gov.loadJournal(JSON.stringify([{ ...line(6), practice: true }]), kept).value.length, 1, "practice runs stay out");
  for (const bad of ["", "[]", "{}", "null", "[null]", "{bad", JSON.stringify(ACCOUNT), '[{"decision":"BLOCK"}]']) same(typeof Gov.loadJournal(bad, kept).error, "string", "journal refused: " + bad.slice(0, 20));
}
{ // Several rows of one stock are one position.
  same(Gov.lots([{ symbol: "vti", qty: 5, price: 300, cost_basis: 280, funds_settle_on: "2026-12-08" }, { symbol: "VTI ", qty: 15, price: 301, cost_basis: 320, funds_settle_on: "2026-12-07" }, {}]),
    { VTI: { qty: 20, price: 301, cost_basis: 310, funds_settle_on: "2026-12-08" } }, "rows are added up");
  const half = { ...ACCOUNT, positions: Gov.lots([{ symbol: "VTI", qty: 9, price: 300 }, { symbol: "VTI" }]) };
  same(blocks(VTI("buy", 1), half), ["well-formed"], "a row with no shares yet blocks instead of counting as none");
  same(Gov.lots([{ symbol: "VTI", qty: 5, cost_basis: 280 }, { symbol: "VTI", qty: 5 }]).VTI.cost_basis, 280, "a missing cost is not counted as zero");
}
{ // Placed orders count until the account is updated.
  const a = { ...ACCOUNT, as_of: "2026-12-07T10:15:00", positions: {}, orders_today: 0 };
  const placed = []; for (let i = 0; i < 3; i++) { placed.push(blocks(VTI("buy", 4), a)); Gov.place(a, VTI("buy", 4)); }
  same(placed, [[], [], ["position-size"]], "the third buy of 4 is over the cap");
  same([a.orders_today, a.pending_orders.length], [3, 3], "each placed order is counted and kept");
  const b = { ...ACCOUNT, pending_orders: [] }; Gov.place(b, VTI("sell", 5));
  same(blocks(VTI("sell", 5), b), ["no-shorts"], "the same shares cannot be sold twice");
  Gov.place(b, { ...VTI("buy", 1), instrument: "option" });
  same(blocks(VTI("buy", 1), b).includes("well-formed"), true, "a placed option cannot be counted, so it blocks");
}
{ // A new day starts with the day's own figures cleared, and nothing else.
  const a = { ...ACCOUNT, _day: "2026-12-07", orders_today: 5, loss_stop_hit_on: "2026-12-07", pending_orders: [VTI("buy", 1)] };
  same([Gov.newDay(a, "2026-12-07"), a.orders_today], [false, 5], "the same day changes nothing");
  same([Gov.newDay(a, "2026-12-08"), a.orders_today, a.start_of_day_equity, a.loss_stop_hit_on, a.pending_orders.length], [true, 0, undefined, undefined, 1], "the next day");
  const old = { ...ACCOUNT }; Gov.newDay(old, "2026-12-08");
  same("orders_today" in old, false, "a count from an unknown day has to be typed again");
}
console.log(`page: ${bookkeeping} bookkeeping checks pass`);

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
