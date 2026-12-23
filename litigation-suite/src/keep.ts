// Saving a draft without losing the lawyer's work. The suite writes the same file names each time it runs; by then the
// lawyer may have spent hours editing the last one. A file that is still exactly what the suite wrote is replaced. A
// file anyone has changed since is kept, under a dated name, before the new one takes its place.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";

// Only fingerprints are stored, of the path and of the contents: no matter name and no text.
const ledger = () => process.env.LS_WRITTEN ?? join(homedir(), ".litigation-suite", "written.json");
const hash = (v: string | Uint8Array) => createHash("sha256").update(v).digest("hex");
const load = async (): Promise<Record<string, string>> => { try { return JSON.parse(await readFile(ledger(), "utf8")); } catch { return {}; } };

/** Writes `bytes` to `file`. Returns the name the earlier, edited version was kept under, if there was one. */
export async function writeKeeping(file: string, bytes: Uint8Array, now = new Date()): Promise<string | undefined> {
  const key = hash(resolve(file)), wrote = await load();
  let kept: string | undefined;
  const old = await readFile(file).catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return undefined; throw e; });
  if (old && hash(old) !== wrote[key]) {
    const two = (n: number) => String(n).padStart(2, "0"), ext = extname(file), stem = basename(file, ext);
    const when = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}`;
    for (let n = 1; ; n++) { kept = `${stem} (your version, kept ${when}${n > 1 ? `, ${n}` : ""})${ext}`; if (!existsSync(join(dirname(file), kept))) break; }
    await rename(file, join(dirname(file), kept));
  }
  await writeFile(file, bytes);
  await mkdir(dirname(ledger()), { recursive: true });
  await writeFile(ledger(), JSON.stringify({ ...(await load()), [key]: hash(bytes) }));
  return kept;
}
