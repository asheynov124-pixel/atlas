import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/load.mjs";

const { hashOfAll, matchScreens, parseAll } = await import("../src/lib/route.ts");

const chat = (id) => ({ view: "chat", id });
const home = { view: "home" };
let k = 100;
const key = () => ++k;
const at = (key, route) => ({ key, route, fresh: 0, draft: `words ${key}` });

test("closing the middle screen with Back keeps the others where they were", () => {
  const now = [at(1, chat("a")), at(2, home), at(3, chat("c"))];
  assert.deepEqual(matchScreens(now, [chat("a"), chat("c")], key).map((s) => s.key), [1, 3]);
  assert.deepEqual(matchScreens(now, [chat("c"), chat("a")], key).map((s) => s.key), [3, 1]);
});

test("a screen that goes somewhere else stays the same screen, and a new one gets its own key", () => {
  const now = [at(1, chat("a"))];
  assert.deepEqual(matchScreens(now, [home], key), [{ ...now[0], route: home }]);
  const two = matchScreens(now, [chat("a"), home], key);
  assert.equal(two[0].key, 1);
  assert.ok(two[1].key > 100 && two[1].draft === undefined);
  assert.equal(new Set(matchScreens([at(1, home), at(2, home)], [home, home], key).map((s) => s.key)).size, 2);
});

test("the address holds every screen, and comes back the same", () => {
  const routes = [chat("abc"), { view: "kept" }, home];
  assert.deepEqual(parseAll(hashOfAll(routes)), routes);
});
