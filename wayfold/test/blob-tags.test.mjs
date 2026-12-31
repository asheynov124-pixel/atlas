import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/load.mjs";

// The live store, as it answers a server: the file compressed, and its tag marked weak.
delete process.env.WAYFOLD_SYNC_DIR;
process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_store1_fake";
const seen = [];
globalThis.fetch = async (url, init = {}) => {
  const headers = new Headers(init.headers);
  seen.push({ method: init.method, headers });
  if (init.method === "GET") return new Response("{}", { headers: { etag: 'W/"abc"', "content-type": "application/octet-stream", "content-length": "2" } });
  return Response.json({ url: "https://x/goals", downloadUrl: "https://x/goals", pathname: "goals/v1.json", contentType: "a/b", contentDisposition: "", etag: '"def"' });
};
const { cupboard } = await import("../src/lib/cupboard.ts");

test("a file read from the live store can be saved again", async () => {
  const box = cupboard();
  const found = await box.read("goals/v1.json", true);
  assert.equal(found.tag, '"abc"');
  assert.equal(seen[0].headers.get("accept-encoding"), "identity");
  assert.equal(await box.write("goals/v1.json", Buffer.from("{}"), 'W/"abc"'), '"def"');
  assert.equal([...seen.at(-1).headers].find(([k]) => k.includes("if-match"))?.[1], '"abc"');
});
