import test from "node:test";
import assert from "node:assert/strict";
import { parseVerdict } from "../src/lib/verdict.ts";

test("reads each verdict and its write-up", () => {
  assert.deepEqual(parseVerdict("VERDICT: CHANGED\nThe sale closed."), { verdict: "changed", body: "The sale closed." });
  assert.deepEqual(parseVerdict("VERDICT: MINOR\n\nMore coverage."), { verdict: "minor", body: "More coverage." });
  assert.deepEqual(parseVerdict("VERDICT: NONE"), { verdict: "none", body: "" });
});

test("drops what Claude says between searches", () => {
  assert.equal(parseVerdict("I'll look for news first.\n\nVERDICT: CHANGED\nIt closed.").body, "It closed.");
});

test("accepts bold markers and uses the last verdict", () => {
  assert.deepEqual(parseVerdict("**VERDICT: NONE**\nhmm\n**VERDICT:** CHANGED\nIt closed."), { verdict: "changed", body: "It closed." });
});

test("an unclear reply is not a verdict", () => {
  assert.equal(parseVerdict("Nothing seems to have changed."), null);
  assert.equal(parseVerdict("VERDICT: CHANGED"), null);
  assert.equal(parseVerdict("VERDICT: MAYBE\nNot sure."), null);
  assert.equal(parseVerdict(""), null);
});
