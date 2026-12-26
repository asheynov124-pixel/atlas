import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { registerPanel } from "../src/wordpanel.ts";

const DOCS = "Library/Containers/com.microsoft.Word/Data/Documents";
const refuse = (code: string) => ({ existsSync: () => true, mkdir: async () => { throw Object.assign(new Error(`${code}: operation not permitted, mkdir`), { code }); }, copyFile: async () => {} }) as any;

test("the panel file goes into Word's folder, and a computer without Word is told apart", async () => {
  const home = await mkdtemp(join(tmpdir(), "ls-word-")), manifest = join(home, "manifest.xml");
  await writeFile(manifest, "<x/>");
  assert.equal((await registerPanel(home, manifest)).state, "no-word");
  await mkdir(join(home, DOCS), { recursive: true });
  assert.equal((await registerPanel(home, manifest)).state, "registered");
  assert.equal(await readFile(join(home, DOCS, "wef", "litigation-suite.xml"), "utf8"), "<x/>");
});

test("macOS refusing access to Word's folder is an answer, not a crash", async () => {
  assert.equal((await registerPanel("/h", "/m", refuse("EPERM"))).state, "blocked");
  assert.equal((await registerPanel("/h", "/m", refuse("EACCES"))).state, "blocked");
  assert.deepEqual(await registerPanel("/h", "/m", refuse("ENOSPC")), { state: "failed", why: "ENOSPC: operation not permitted, mkdir" });
});
