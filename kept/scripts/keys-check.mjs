// npm run keys-check — asks the production app to make one cheap call per service and prints PASS/FAIL.
// The keys live only in Vercel; this script only needs the production URL and CRON_SECRET.
import { adminConfig, call, table } from "./_admin.mjs";

const cfg = adminConfig();
const { rows, missing } = await call(cfg, "GET", "/api/admin/keys-check");
table(rows, ["service", "result", "detail"]);
if (missing?.length) console.log(`\nSettings not yet added in Vercel: ${missing.join(", ")}`);
process.exit(rows.every((r) => r.result === "PASS") && !missing?.length ? 0 : 1);
