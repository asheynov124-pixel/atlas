// npm run live-check — re-runs BUILD.md §3 step 4 against production and prints PASS / FALLBACK-USED per item.
//
//   npm run live-check                 # everything that needs no human: citations, anthropic, resend, supabase, exa
//   npm run live-check -- cl-start     # create the CourtListener test alert
//   npm run live-check -- cl-wait      # wait for CourtListener's test event (Adi clicks "Send test"), then clean up
//   npm run live-check -- summary      # print the latest results table
//
// Exa: creates a 7-day test monitor, triggers it, waits up to 10 minutes for its signed webhook,
// records the longest interval accepted, lists runs, deletes it.
import { adminConfig, call, sleep, table } from "./_admin.mjs";

const cfg = adminConfig();
const args = process.argv.slice(2);
const wanted = args.length ? args : ["citations", "anthropic", "resend", "supabase", "exa"];

async function step(name) {
  const r = await call(cfg, "POST", `/api/admin/live-check?step=${encodeURIComponent(name)}`);
  return r.result;
}

async function exa() {
  const start = await step("exa-start");
  console.log(`exa: ${start.detail}`);
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    await sleep(20_000);
    const s = await step("exa-status");
    const signed = (s.deliveries ?? []).filter((d) => d.signature_ok).length;
    const runs = (s.runs ?? []).map((r) => r.status).join(",") || "none";
    console.log(`exa: runs [${runs}], verified deliveries ${signed}`);
    if (signed > 0) break;
  }
  const fin = await step("exa-finish");
  console.log(`exa: ${fin.result} — ${fin.detail}`);
}

async function clWait() {
  const minutes = Number(process.env.CL_WAIT_MINUTES ?? 15);
  const deadline = Date.now() + minutes * 60_000;
  while (Date.now() < deadline) {
    const s = await step("cl-status");
    console.log(`courtlistener: events received ${s.deliveries?.length ?? 0}`);
    if ((s.deliveries?.length ?? 0) > 0) break;
    await sleep(15_000);
  }
  const fin = await step("cl-finish");
  console.log(`courtlistener: ${fin.result} — ${fin.detail}`);
}

for (const name of wanted) {
  try {
    if (name === "exa") await exa();
    else if (name === "cl-wait") await clWait();
    else if (name === "summary") break;
    else {
      const r = await step(name);
      console.log(`${name}: ${r.result ?? ""} ${r.detail ?? JSON.stringify(r)}`);
    }
  } catch (e) {
    console.log(`${name}: ERROR ${e.message}`);
  }
}

console.log("\nLive capability check");
table(await step("summary"), ["item", "result", "detail"]);
