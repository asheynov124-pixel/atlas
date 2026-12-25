// Lets `node --test` import the app's own source files: TypeScript and JSX, the "@/" shortcut,
// and imports without a file extension. Import this before any file under src/.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));

// Tests never leave this machine, whatever is set in the shell they run from.
for (const k of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NODE_USE_ENV_PROXY", "AI_GATEWAY_API_KEY"]) {
  delete process.env[k];
  delete process.env[k.toLowerCase()];
}
process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9"; // nothing listens here; fake-claude.mjs sets a real one
process.env.ANTHROPIC_API_KEY = "test-key";

const withExtension = (path) => ["", ".ts", ".tsx"].map((x) => path + x).find((p) => /\.tsx?$/.test(p) && existsSync(p));

registerHooks({
  resolve(spec, context, next) {
    if (spec === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    if (spec === "next/server") return next("next/server.js", context);
    const from = context.parentURL ?? "";
    const path = spec.startsWith("@/") ? SRC + spec.slice(2) : spec.startsWith(".") && from.startsWith("file:") ? fileURLToPath(new URL(spec, from)) : null;
    const file = path && withExtension(path);
    return file ? { url: pathToFileURL(file).href, shortCircuit: true } : next(spec, context);
  },
  load(url, context, next) {
    if (!/^file:.*\/src\/.*\.tsx?$/.test(url)) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
