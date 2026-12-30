import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");
const published = (process.env.CURSOR_APP_ID ?? "").trim() !== "";
const host = published ? "0.0.0.0" : "127.0.0.1";
const port = published ? process.env.PORT?.trim() || "4310" : "4310";

const child = spawn(process.execPath, [nextBin, "start", "--hostname", host, "--port", port], {
  stdio: "inherit",
  env: process.env,
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});
