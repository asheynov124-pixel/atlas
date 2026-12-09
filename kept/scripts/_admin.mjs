// Shared helpers for the admin scripts. Credentials come from .env.local (pulled from Vercel) or from
// the file named by KEPT_ADMIN_FILE ({"baseUrl": "...", "cronSecret": "..."}). Values are never printed.
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function adminConfig() {
  const envFile = join(root, ".env.local");
  if (existsSync(envFile) && typeof process.loadEnvFile === "function") process.loadEnvFile(envFile);
  let baseUrl = process.env.KEPT_BASE_URL || process.env.WEBHOOK_BASE_URL;
  let cronSecret = process.env.CRON_SECRET;
  const file = process.env.KEPT_ADMIN_FILE;
  if (file && existsSync(file)) {
    const j = JSON.parse(readFileSync(file, "utf8"));
    baseUrl = j.baseUrl ?? baseUrl;
    cronSecret = j.cronSecret ?? cronSecret;
  }
  if (!baseUrl || !cronSecret) {
    console.error("Missing the production URL or CRON_SECRET. Pull them with `vercel env pull .env.local` (see RUNBOOK.md).");
    process.exit(2);
  }
  return { baseUrl: baseUrl.replace(/\/+$/, ""), cronSecret };
}

export async function call(cfg, method, path) {
  const res = await fetch(`${cfg.baseUrl}${path}`, { method, headers: { Authorization: `Bearer ${cfg.cronSecret}` } });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 300) };
  }
  if (!res.ok) throw new Error(`${method} ${path} -> HTTP ${res.status}: ${JSON.stringify(body).slice(0, 400)}`);
  return body;
}

export function table(rows, cols) {
  const widths = cols.map((c) => Math.min(90, Math.max(c.length, ...rows.map((r) => String(r[c] ?? "").length))));
  const line = (vals) => vals.map((v, i) => String(v ?? "").slice(0, widths[i]).padEnd(widths[i])).join("  ");
  console.log(line(cols));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const r of rows) console.log(line(cols.map((c) => r[c])));
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
