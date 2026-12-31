import { test } from "node:test";
import assert from "node:assert/strict";
import { guess, missing } from "../src/lib/guess.ts";
import { CREW } from "../src/lib/crew.ts";

const IDS = new Set(CREW.map((a) => a.id));

// The plainest way to ask each person for their own job. If one of these breaks, the front page looks broken.
const PLAIN = {
  "Proofread this letter to my landlord": "quill",
  "Write a cover letter for a teaching job": "quill",
  "Build me a tip calculator": "chassis",
  "Write an Instagram caption for my bakery opening": "vee",
  "Compare heat pumps and gas boilers for an old house": "voss",
  "Make a packing list for four days in Lisbon": "pip",
  "Should I take the new job or stay where I am?": "milo",
  "Translate good morning into Portuguese": "blip",
};

test("a plain request goes to the person whose job it is", () => {
  for (const [text, who] of Object.entries(PLAIN)) {
    const g = guess(text);
    assert.equal(g.who, who, `${text} -> ${g.state} ${g.who}`);
    assert.ok(g.state === "sure" || g.state === "probably", `${text} -> ${g.state}`);
  }
});

test("asked to build you something, it's the one who builds, unless it's built out of words", () => {
  const surely = (t) => { const g = guess(t); return g.state === "sure" && g.who; };
  for (const t of ["Build me a to-do list for the week", "Build me a packing list", "Can you build me a schedule for the kids", "Build us a quiz about birds", "Build me a case tracker for my files", "build me a meal plan app", "Build me an app to plan meals", "Build me a letter-writing app please", "Build me a page about my case"]) assert.equal(surely(t), "chassis", t);
  for (const t of ["Build me a case for buying", "Build me a case", "build us a plan for the garden", "Build me a strong argument against moving", "build trust with my team", "Build me a cross-examination outline", "Build me a two-week plan", "Build me a memo on the new lease", "Build me a brief", "Build me an argument in favor of moving"]) assert.notEqual(surely(t), "chassis", t);
  assert.equal(surely("Plan a trip to Lisbon"), "pip");
});

test("it doesn't claim to know when there is nothing to go on", () => {
  for (const text of ["", "   ", "hi", "ok", "thanks!", "👍", "…", "?", "asdf qwer zxcv", "おはようございます", "1234"])
    assert.notEqual(guess(text).state, "sure", JSON.stringify(text));
  assert.equal(guess("").state, "quiet");
});

test("one flimsy word isn't enough to lean on", () => {
  for (const text of ["it was sunny and then it rained", "the blue one or the green one", "we were there for a month and it was lovely"])
    assert.equal(guess(text).state, "unsure", `${text} -> ${guess(text).who}`);
});

test("whatever you type, the answer is well formed", () => {
  const odd = [
    ...Object.keys(PLAIN), ...Object.keys(PLAIN).map((t) => t.toUpperCase()), "(((", "[a-z]+\\d{3}$", "\u0000\ud83d", "a".repeat(5000), "should i ".repeat(600),
    "Proofread\nthis\n\nletter", "مرحبا اكتب رسالة", "please ".repeat(900) + "write a letter", "write write write", "a\u0301bc caption for x",
  ];
  const typed = Object.keys(PLAIN).flatMap((t) => [...t].map((_, i) => t.slice(0, i + 1)));
  for (const text of [...odd, ...typed]) {
    const g = guess(text);
    const named = g.state === "sure" || g.state === "probably" || g.state === "either";
    assert.equal(!!g.who, named, text.slice(0, 60));
    assert.equal(!!g.other, g.state === "either");
    for (const id of [g.who, g.other]) if (id) assert.ok(IDS.has(id));
    if (g.other) assert.notEqual(g.who, g.other);
    assert.equal(g.marks.length > 0, named, `the words that decided it are shown: ${text.slice(0, 60)}`);
    let last = 0;
    for (const [a, b] of g.marks) {
      assert.ok(a >= last && b > a && b <= text.length, `marks in order and inside the text: ${text.slice(0, 60)}`);
      last = b;
    }
  }
});

test("it is quick enough to run on every letter", () => {
  const long = "Could you look over this for me and say what you think about the plan we discussed? ".repeat(36);
  guess(long);
  const from = performance.now();
  for (let i = 0; i < 20; i++) guess(long.slice(0, long.length - i));
  assert.ok((performance.now() - from) / 20 < 25, "under 25 ms for 3,000 characters");
});

test("it notices when the thing you mention isn't there", () => {
  assert.ok(missing("Tighten this email so it sounds like me", false));
  assert.ok(!missing("Tighten this email so it sounds like me", true));
  assert.ok(!missing("Build me a tip calculator", false));
  assert.ok(!missing("", false));
  for (const [text, noun] of [["can you proofread this email before I send it", "email"], ["can you check the lease I've attached", "lease"], ["is this contract legit", "contract"]])
    assert.equal(missing(text, false), noun);
  for (const text of ["this report is due Monday", "write a cover letter for a teaching job", "how do I edit a photo on my phone", "should I get a lawyer to check my contract"])
    assert.equal(missing(text, false), null, text);
});
