// Kept artifact test harness.
// Loads index.html in Chromium with a fake window.claude (sample, db, user, mcp, downloads)
// and walks through the main flows. All data is made up (a fictional town called Fernhollow).
// Run: node test-harness.mjs
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import fs from "node:fs";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require("/opt/node22/lib/node_modules/playwright"); }
const { chromium } = playwright;

const here = path.dirname(fileURLToPath(import.meta.url));
const pageUrl = pathToFileURL(path.join(here, "index.html")).href;
const shots = path.join(here, "shots");
fs.mkdirSync(shots, { recursive: true });

/* ---------------- the stub, injected before the page runs ---------------- */
function installStub() {
  window.__KEPT_TEST_FAST = true;
  const today = (() => { const d = new Date(); const z = n => String(n).padStart(2, "0"); return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()); })();
  const stub = { calls: [], mcpCalls: [], saved: [], store: new Map() };
  window.__stub = stub;

  // ---- db ----
  const listeners = new Set();
  const notify = () => setTimeout(() => { for (const l of listeners) l(); }, 0);
  const clone = o => JSON.parse(JSON.stringify(o));
  const snapDoc = (id, d) => { const f = d ? Object.freeze(clone(d)) : undefined; return { id, exists: !!d, data: () => f, metadata: { fromCache: false, hasPendingWrites: false } }; };
  const colDocs = cp => { const out = []; for (const [p, d] of stub.store) { const i = p.lastIndexOf("/"); if (p.slice(0, i) === cp) out.push({ id: p.slice(i + 1), d }); } return out; };
  function query(cp, order, lim) {
    const run = () => {
      let docs = colDocs(cp);
      if (order) docs.sort((a, b) => { const x = a.d[order.f], y = b.d[order.f]; if (x === y) return 0; if (x === undefined) return 1; if (y === undefined) return -1; return (x < y ? -1 : 1) * (order.dir === "desc" ? -1 : 1); });
      else docs.sort((a, b) => (a.id < b.id ? -1 : 1));
      if (lim) docs = docs.slice(0, lim);
      const ds = docs.map(x => snapDoc(x.id, x.d));
      return { docs: ds, size: ds.length, empty: !ds.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } };
    };
    return {
      where: () => query(cp, order, lim), orderBy: (f, dir) => query(cp, { f, dir }, lim), limit: n => query(cp, order, n),
      get: async () => run(),
      onSnapshot(cb) { const l = () => cb(run()); listeners.add(l); setTimeout(l, 5); return () => listeners.delete(l); }
    };
  }
  function docRef(p) {
    if (p.split("/").length % 2) throw new TypeError("document path needs an even number of segments: " + p);
    return {
      id: p.split("/").pop(), path: p,
      get: async () => snapDoc(p.split("/").pop(), stub.store.get(p)),
      set: async d => { stub.store.set(p, clone(d)); notify(); },
      update: async d => { if (!stub.store.has(p)) throw { code: "invalid_argument" }; stub.store.set(p, Object.assign(stub.store.get(p), clone(d))); notify(); },
      delete: async () => { stub.store.delete(p); notify(); },
      onSnapshot(cb) { const l = () => cb(snapDoc(p.split("/").pop(), stub.store.get(p))); listeners.add(l); setTimeout(l, 5); return () => listeners.delete(l); },
      collection: sub => colRef(p + "/" + sub)
    };
  }
  function colRef(p) {
    if (p.split("/").length % 2 === 0) throw new TypeError("collection path needs an odd number of segments: " + p);
    return Object.assign(query(p), { path: p, doc: id => docRef(p + "/" + (id || Math.random().toString(36).slice(2))), add: async d => { const r = docRef(p + "/" + Math.random().toString(36).slice(2)); await r.set(d); return r; } });
  }
  stub.patch = (match, fields) => { for (const [p, d] of stub.store) if (match(p, d)) stub.store.set(p, Object.assign({}, d, fields)); notify(); };
  stub.find = match => { const out = []; for (const [p, d] of stub.store) if (match(p, d)) out.push({ path: p, data: d }); return out; };

  // ---- sample ----
  const web = (url, title) => ({ url, title });
  function respond(task, input) {
    if (task === "GUARD") return { text: JSON.stringify(/my client/i.test(input) ? { likely_client_info: true, reason: "It describes a specific person and incident." } : { likely_client_info: false, reason: "General question." }) };
    if (task === "CLQUERY") return { text: JSON.stringify({ q: "\"substantial compliance\" notice" }) };
    if (task === "ANSWER" && /CourtListener results/.test(input)) {
      return {
        text: JSON.stringify({
          answer: [
            { s: "New Jersey courts apply substantial compliance to some statutory notice requirements when the purpose of the notice was met.", cite: [1] },
            { s: "In Kent Motor Cars, Inc. v. Reynolds & Reynolds, Co., 207 N.J. 428 (2011), the Supreme Court discussed how courts weigh procedural requirements.", cite: [1] },
            { s: "A later opinion, Quillfeather v. Marrow Township, 999 N.J. 999 (2030), is said to extend the rule.", cite: [2] },
            { s: "The notice provision in N.J.S.A. 59:8-8 is often cited in this context.", cite: [3] },
            { s: "This is not a complete search for adverse authority.", cite: [] }
          ],
          sources: [{ n: 3, url: "https://law.example.edu/nj-notice-rules", title: "Notice rules overview", site: "law.example.edu", date: "2026-05-01" }]
        }),
        sources: [web("https://law.example.edu/nj-notice-rules", "Notice rules overview")]
      };
    }
    if (task === "ANSWER") {
      return {
        text: "```json\n" + JSON.stringify({
          answer: [
            { s: "Fernhollow's 2026 recycling ordinance moved curbside glass pickup to every other Tuesday starting in March 2026.", cite: [1] },
            { s: "The town council said the change saves about $40,000 a year.", cite: [2] },
            { s: "A neighborhood blog reported that fines doubled to $50.", cite: [3] },
            { s: "The ordinance passed by a 4 to 1 vote.", cite: [] },
            { s: "Residents can check the schedule on the town's recycling page.", cite: [1] },
            { s: "A forum thread also discussed the glass schedule.", cite: [1, 4] }
          ],
          sources: [
            { n: 1, url: "https://fernhollow.example.gov/recycling", title: "Recycling schedule", site: "fernhollow.example.gov", date: "2026-03-01" },
            { n: 2, url: "https://news.example.com/fernhollow-recycling-savings?utm_source=feed", title: "Council explains recycling savings", site: "news.example.com", date: "2026-02-20" },
            { n: 3, url: "https://madeup-blog.example.net/fines", title: "Fines doubled?", site: "madeup-blog.example.net", date: "2026-04-02" },
            { n: 4, url: "https://www.quora.com/fernhollow-glass", title: "Forum answer about glass", site: "quora.com", date: "2026-03-05" }
          ]
        }) + "\n```",
        sources: [web("https://www.fernhollow.example.gov/recycling/", "Recycling schedule"), web("https://news.example.com/fernhollow-recycling-savings", "Council explains recycling savings"), web("https://www.quora.com/fernhollow-glass", "Forum answer about glass")]
      };
    }
    if (task === "RECHECK") {
      const legal = /substantial compliance/i.test(input);
      const url = legal ? "https://law.example.edu/new-notice-guidance" : "https://fernhollow.example.gov/recycling-update-" + Math.abs([...input].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7));
      return { text: JSON.stringify({ items: [{ url, title: legal ? "New notice guidance" : "Council adds plastic film drop-off", site: legal ? "law.example.edu" : "fernhollow.example.gov", date: today, summary: "A new program starts next month." }, { url: "https://unverified.example.org/rumor", title: "Rumor", site: "unverified.example.org", date: today }] }), sources: [web(url, "New item")] };
    }
    if (task === "MATERIALITY") return { text: JSON.stringify({ verdict: "MATERIAL", confidence: 0.9, reason: "Adds a new program.", material_item_ids: [1] }) };
    if (task === "UPDATE") return { text: JSON.stringify({ update: [{ s: "The council added a plastic film drop-off at the town garage starting January 5, 2027.", cite: [1] }], effect: null, why: null }) };
    if (task === "DISAGREE") {
      const n = Number((input.match(/numbered from (\d+)/) || [])[1] || 9);
      return { text: JSON.stringify({ sentences: [{ s: "Some commentators argue that strict compliance still governs notice under the Tort Claims Act.", cite: [n] }], sources: [{ n, url: "https://bar.example.org/strict-view", title: "The case for strict compliance", site: "bar.example.org", date: "2026-08-01" }] }), sources: [web("https://bar.example.org/strict-view", "The case for strict compliance")] };
    }
    return { text: "{}" };
  }
  async function sample(input, opts = {}) {
    stub.calls.push({ task: (String(input).match(/Task: (\w+)/) || [])[1], opts: { webSearch: opts.webSearch, modelTier: opts.modelTier } });
    const task = (String(input).match(/Task: (\w+)/) || [])[1];
    const r = respond(task, String(input));
    await new Promise(res => setTimeout(res, 40));
    if (opts.signal && opts.signal.aborted) throw { code: "cancelled", message: "aborted" };
    if (opts.onText) opts.onText({ text: r.text, delta: r.text });
    const out = { text: r.text, truncated: false, modelTierApplied: opts.modelTier || "default" };
    if (opts.webSearch) out.sources = r.sources || [];
    return out;
  }
  sample.json = async (input, opts = {}) => { const r = await sample(input, opts); const t = r.text.replace(/^```json\n|\n```$/g, ""); return JSON.parse(t); };
  sample.limits = async () => ({ maxPromptBytes: 262144, webSearch: { maxSearches: 5 } });

  // ---- mcp (CourtListener) ----
  const mcp = {
    listTools: async () => ({ servers: [{ server: "CourtListener", authStatus: "connected", tools: [{ name: "search" }, { name: "analyze_citations" }, { name: "extract_citations" }] }] }),
    callTool: async (server, tool, input) => {
      stub.mcpCalls.push({ tool, input });
      let payload;
      if (tool === "search") {
        payload = input.filed_after
          ? { count: 1, results: [{ absolute_url: "/opinion/999002/doe-v-fernhollow-planning-board/", caseName: "Doe v. Fernhollow Planning Board", citation: [], cluster_id: 999002, court_id: "njsuperctappdiv", dateFiled: today, status: "Unpublished" }] }
          : { count: 2, results: [
              { absolute_url: "/opinion/2326701/kent-motor-cars-inc-v-reynolds-reynolds-co/", caseName: "Kent Motor Cars, Inc. v. Reynolds & Reynolds, Co.", citation: ["207 N.J. 428"], cluster_id: 2326701, court_id: "nj", dateFiled: "2011-07-26", status: "Published", opinions: [{ snippet: "the doctrine of <mark>substantial compliance</mark>" }] },
              { absolute_url: "/opinion/999001/quillfeather-v-marrow-township/", caseName: "Quillfeather v. Marrow Township", citation: [], cluster_id: 999001, court_id: "njsuperctappdiv", dateFiled: "2026-11-20", status: "Unpublished" }] };
      } else if (tool === "analyze_citations") {
        const cases = [];
        if (input.text.includes("207 N.J. 428")) cases.push({ citation: "207 N.J. 428", status: "found", case_name: "Kent Motor Cars, Inc. v. Reynolds & Reynolds, Co.", cluster_id: 2326701, date_filed: "2011-07-26" });
        if (input.text.includes("999 N.J. 999")) cases.push({ citation: "999 N.J. 999", status: "not_found" });
        payload = { counts: { occurrences: cases.length, case_citations: cases.length, pending: 0 }, cases };
      } else payload = {};
      return { content: [{ type: "text", text: JSON.stringify(payload) }], payload };
    }
  };
  const user = { id: async () => "utest1", isOwner: async () => true, canEdit: async () => true };
  const downloads = { save: async ({ filename, data }) => { stub.saved.push({ filename, data }); } };
  const caps = { sample, db: { doc: docRef, collection: colRef }, user, mcp, downloads };
  window.claude = { use: async name => { await new Promise(r => setTimeout(r, 10)); return caps[name] || null; } };
}

/* ---------------- the run ---------------- */
const errors = [];
const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail }); console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); }

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await context.addInitScript(installStub);
const page = await context.newPage();
page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
page.on("pageerror", e => errors.push("pageerror: " + e.message));

const shot = async name => { await page.waitForTimeout(80); await page.screenshot({ path: path.join(shots, name + ".png") }); };
const idle = async () => { await page.waitForFunction(() => !document.getElementById("status-text") && !/Checking \d+ of|Replaying \d+ of/.test(document.body.innerText), null, { timeout: 15000 }); await page.waitForTimeout(60); };
const go = async hash => { await page.evaluate(h => { location.hash = h; }, hash); await page.waitForTimeout(80); };
const ask = async (q, mode) => {
  await go("home");
  await page.getByRole("radio", { name: mode }).click();
  await page.fill("#q", q);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await page.waitForTimeout(50);
  await idle();
};
const callCount = () => page.evaluate(() => window.__stub.calls.length);

try {
  await page.goto(pageUrl);
  await page.waitForSelector("text=Ask anything. Kept will tell you when it changes.");
  await page.waitForFunction(() => window.__stub.find(p => p.includes("/modes/")).length === 2);
  check("empty state shows and Modes are seeded", true);
  await page.evaluate(() => document.documentElement.dataset.theme = "light");
  await shot("01-home-empty-light");

  // 1. General search
  await ask("What changed in the 2026 town recycling ordinance in Fernhollow?", "General");
  const gen = await page.textContent("#answer-card");
  check("general: answer shows", gen.includes("every other Tuesday"));
  check("general: source from search results is kept (www/utm normalised)", gen.includes("Council explains recycling savings"));
  check("general: sentence citing an unverified URL removed", !gen.includes("fines doubled"));
  check("general: unsourced factual sentence removed", !gen.includes("4 to 1 vote"));
  check("general: removed count shown", gen.includes("2 unsourced sentences removed"));
  check("general: source from a Mode's blocked site dropped", !gen.includes("Forum answer about glass") && !gen.includes("quora"));
  check("general: superscripts present", (await page.$$("#answer-card sup.ref button")).length >= 3);
  check("general: dormant Thread saved", (await page.evaluate(() => window.__stub.find((p, d) => p.includes("/threads/") && d.status === "dormant").length)) === 1);
  await shot("02-general-answer-light");

  // 2. Litigator search
  await ask("Does substantial compliance satisfy a statutory notice requirement in New Jersey?", "Litigator");
  const lit = await page.textContent("#answer-card");
  check("litigator: grey confidentiality line", (await page.textContent("#view")).includes("Public legal questions only — no client names or facts."));
  check("litigator: verified citation", lit.includes("207 N.J. 428") && lit.includes("Verified in CourtListener"));
  check("litigator: not-found citation kept and labelled", lit.includes("999 N.J. 999") && lit.includes("Not found in CourtListener — verify"));
  check("litigator: CourtListener source listed", lit.includes("From CourtListener") && lit.includes("unpublished"));
  const tasks = await page.evaluate(() => window.__stub.calls.map(c => c.task));
  check("litigator: P6 guard ran before the answer", tasks.lastIndexOf("GUARD") < tasks.lastIndexOf("ANSWER"));
  const toolsUsed = await page.evaluate(() => window.__stub.mcpCalls.map(c => c.tool));
  check("litigator: CourtListener search + citation check", toolsUsed.includes("search") && toolsUsed.includes("analyze_citations"));
  const ansCall = await page.evaluate(() => window.__stub.calls.filter(c => c.task === "ANSWER").pop());
  check("litigator: answer call used web search", ansCall.opts.webSearch === true);
  await page.$eval("#answer-card", el => el.scrollIntoView());
  await shot("03-litigator-answer-light");

  // 3. Keep (writes the strongest disagreement)
  await page.getByRole("button", { name: "Keep daily" }).click();
  await page.waitForTimeout(50);
  await idle();
  await page.getByRole("button", { name: "Open Thread" }).click();
  await page.waitForSelector("text=Strongest disagreement");
  const th = await page.textContent("#view");
  check("keep: thread active", th.includes("Active · checked daily"));
  check("keep: strongest disagreement written", th.includes("strict compliance still governs"));
  check("thread: possible adverse authority section, no all-clear", th.includes("Possible adverse authority") && th.includes("not a complete search for adverse authority") && !/no adverse authority/i.test(th));
  check("thread: sources watched line", th.includes("Sources watched: CourtListener"));
  const litThreadId = await page.evaluate(() => location.hash.replace("#thread-", ""));
  await shot("04-thread-litigator-light");

  // 4. Due re-check produces a MATERIAL feed card
  await page.evaluate(() => window.__stub.patch((p, d) => p.includes("/threads/") && /Fernhollow/.test(d.question), { last_checked_at: Date.now() - 31 * 86400000 }));
  await go("home");
  await page.waitForSelector("#hdr-check:not([hidden])");
  check("recheck: header shows one due", (await page.textContent("#hdr-check")) === "Check due (1)");
  await page.click("#hdr-check");
  await page.waitForTimeout(50);
  await idle();
  const feed = await page.textContent("#view");
  check("recheck: MATERIAL feed card appears", feed.includes("plastic film drop-off") && feed.includes("here's what changed. Keep following?"));
  check("recheck: unverified item ignored", !feed.includes("Rumor"));
  check("recheck: summary line", feed.includes("1 with a material change"));
  await shot("05-feed-material-light");

  // 5. Rating
  await page.getByRole("button", { name: "Useful", exact: true }).first().click();
  await page.waitForTimeout(100);
  check("feed: rating saved", (await page.evaluate(() => window.__stub.find((p, d) => p.includes("/updates/") && d.rating === "useful").length)) === 1);

  // 6. Private blocklist hit (no network call)
  await go("prefs");
  await page.fill("#bl-text", "Zarnowski");
  await page.getByRole("button", { name: "Save blocklist" }).click();
  await page.waitForTimeout(80);
  check("blocklist: saved only on this device", (await page.evaluate(() => localStorage.getItem("kept.blocklist.v1"))) === "[\"Zarnowski\"]" && (await page.evaluate(() => !JSON.stringify([...window.__stub.store.values()]).includes("Zarnowski"))));
  await shot("06-settings-light");
  const before = await callCount();
  const mcpBefore = await page.evaluate(() => window.__stub.mcpCalls.length);
  await ask("Is the ZARNOWSKI family liable for the fence?", "General");
  const bl = await page.textContent("#view");
  check("blocklist: blocked and names the word", bl.includes("Blocked on this device: “Zarnowski”"));
  check("blocklist: no network call", (await callCount()) === before && (await page.evaluate(() => window.__stub.mcpCalls.length)) === mcpBefore);
  await shot("07-blocklist-hit-light");

  // 7. P6 client-facts guard
  await ask("My client slipped on ice outside a diner on March 3 — can she sue the owner?", "Litigator");
  const g = await page.textContent("#view");
  check("P6: flagged and stopped with rephrase message", g.includes("Kept stopped before searching") && g.includes("Rephrase it as a general legal question"));
  const afterGuard = await page.evaluate(() => window.__stub.calls.slice(-1)[0].task);
  check("P6: nothing after the guard", afterGuard === "GUARD");
  await shot("08-p6-flag-light");

  // 8. Replay of two lines
  await go("replay");
  await page.fill("#replay-text", "What did Fernhollow change about leaf collection? | 2026-09-01\nHow do the 2026 town recycling rules in Fernhollow treat glass?\nWhat did the Zarnowski hearing decide?");
  await page.getByRole("button", { name: "Preview" }).click();
  check("replay: preview lists two lines", (await page.$$eval(".card ol li", els => els.length)) >= 2);
  await page.getByRole("button", { name: "Run replay" }).click();
  await page.waitForTimeout(50);
  await idle();
  const rp = await page.textContent("#view");
  check("replay: both lines done", (rp.match(/Done/g) || []).length === 2);
  check("replay: replay threads saved", (await page.evaluate(() => window.__stub.find((p, d) => p.includes("/threads/") && d.replay).length)) === 2);
  check("replay: job state saved for resume", (await page.evaluate(() => window.__stub.find(p => p.endsWith("/meta/replay")).length)) === 1);
  check("replay: blocklisted line and word never reach db", await page.evaluate(() => !JSON.stringify([...window.__stub.store.values()]).toLowerCase().includes("zarnowski") && window.__stub.find(p => p.endsWith("/meta/replay"))[0].data.lines.length === 2));
  await shot("09-replay-light");
  await go("home");
  check("replay: 'Since you asked' cards", (await page.textContent("#view")).includes("Since you asked:"));

  // 9. Test mode injection
  await go("prefs");
  await page.check("#set-test");
  await page.waitForTimeout(80);
  await go("thread-" + litThreadId);
  await page.getByRole("button", { name: "Inject test change" }).click();
  await page.waitForTimeout(80);
  await go("home");
  check("test mode: TEST card in feed", (await page.$$("article .chip.test")).length === 1);
  await shot("10-feed-test-light");

  // 10. Download my data (no blocklist inside)
  await go("prefs");
  await page.getByRole("button", { name: "Download my data" }).click();
  await page.waitForTimeout(80);
  const saved = await page.evaluate(() => window.__stub.saved[0]);
  check("download: JSON saved without blocklist", saved && /^kept-data-\d{4}-\d{2}-\d{2}\.json$/.test(saved.filename) && !saved.data.includes("Zarnowski") && JSON.parse(saved.data).threads.length >= 4);

  // 11. Other screens, light and dark
  for (const theme of ["light", "dark"]) {
    await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
    for (const v of ["home", "threads", "tools", "stats", "memory", "modes", "missed", "prefs", "replay"]) { await go(v); await shot("s-" + v + "-" + theme); }
    await go("thread-" + litThreadId); await shot("s-thread-" + theme);
  }
  await page.evaluate(() => document.documentElement.removeAttribute("data-theme"));
  await go("home"); await shot("s-home-system");
  const noSideScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.getElementById("main").scrollWidth <= window.innerWidth);
  check("layout: no sideways scroll at 390px", noSideScroll);

  // 12. Stats exclude TEST and Replay
  await go("stats");
  const st = await page.textContent("#view");
  check("stats: page renders with health", st.includes("Health") && st.includes("Threads due now"));
  check("stats: Day-30 gates and recall shown", st.includes("Day-30 gates") && st.includes("Recall") && st.includes("Topics with a real change"));
} catch (e) {
  errors.push("harness: " + (e && e.stack || e));
}

await browser.close();
check("no console errors", errors.length === 0, errors.join("\n"));
const failed = results.filter(r => !r.ok);
console.log("\n" + (results.length - failed.length) + "/" + results.length + " checks passed. Screenshots in " + shots);
process.exit(failed.length ? 1 : 0);
