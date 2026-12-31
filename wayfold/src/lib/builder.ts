"use client";

import { findApp } from "./apps";
import { runApp, type RunEnd } from "./build-run";
import { LIMITS, readCall, toolName, type Call } from "./build-tools";
import type { FileCall, work as Work, Worked } from "./build-files";
import { AGENTS, type AgentId, type ModelKey } from "./crew";
import { inShort, linesOf } from "./diff";
import type { Outgoing } from "./files";
import { uid } from "./store";
import { Log, post, type Ask, type Block, type End, type Line, type StreamResult } from "./stream";
import { exact, type AppFile, type Build, type Did, type Edit, type Now } from "./work";
import { splitRemember } from "./you";

// A reply that may turn into building something. Claude asks for its tools, they do their work here in the browser, and
// their answers go back with the next request, until it's done. An ordinary reply is one request, and ends there.

export type BuildArgs = Ask & {
  base?: { files: AppFile[]; version: number; latest?: number; rough?: boolean }; // what the chat has made so far: baseOf(). Or an older version, and the number of the latest
  older(version: number): AppFile[] | null; // filesAt()
  left(): number; // dollars left of today's limit
  chatId: string; // whose workspace shows the tests: setRoom()
  store: string; // where the app keeps what the user saved in it: savedKey()
};
/** The reply so far, to keep with the message. `agent` and `model` come once, when Auto has picked. */
export type Part = { did: Did[]; build?: Build; text: string; thinking: string; agent?: AgentId; model?: ModelKey };
export type Hearing = { now(n: Now): void; keep(part: Part): void; spent(total: number): void }; // total: dollars for this message so far

const MOST_USD = 0.75; // for one message. After that there is one more turn, for words
const MOST_STEPS = 1_200_000; // characters. The server takes a little more
const MOST_SENT = 4_300_000; // bytes. The host refuses a request over 4.5 MB
const LIMIT = "This stopped at today’s limit. Allow more under Spending to carry on.";

type Result = { id: string; text: string; error?: boolean };
type Turn = { content: Block[]; results: Result[] };

const load = () => import("./build-files"); // brings a parser along, so it waits until something is built

export async function buildReply({ base = { files: [], version: 0 }, older, left, chatId, store, ...asked }: BuildArgs, on: Hearing, signal: AbortSignal, run = runApp): Promise<StreamResult & { did: Did[]; took: number; build?: Build }> {
  const log = new Log(asked.agentId === "auto", on.now);
  // These two stay the same in every request, or Claude loses its earlier reasoning. Only what is added in post() may change.
  const fixed = { id: uid() + uid(), day: today(), ...(fits(base.files) ? base : { files: [], version: 0 }) };
  let ask: Ask = { ...asked, messages: fixed.files.length && mayBuild(asked) ? asked.messages.map(withoutCode) : asked.messages };
  const bench = new Bench(fixed.files, older, log, (files, call, onStep) => run(files, call, { chatId, store }, onStep, signal));
  let turns: Turn[] = [];
  let cost = 0;
  let wrap = false; // the next turn is the last, and only for words
  let spentUp = false; // today's limit is what made it the last
  let again = false; // the last try was cut off for being too long
  let drops = 0; // in a row
  let call: Writing | undefined; // set once Claude uses a tool, so this is a build
  let back = () => {};

  const keep = (who: Pick<Part, "agent" | "model"> = {}) => on.keep({ did: log.did, ...(bench.build ? { build: bench.build } : {}), text: splitRemember(log.text).text, thinking: log.thinking, ...who });
  const hear = (l: Line) => {
    if (l.in !== undefined) return call?.more(l.in);
    if (l.tool !== undefined) {
      void load().catch(() => {}); // so it's there when the turn is over
      log.said();
      call = new Writing(l.tool, log);
    } else if (l.redo) back();
    else log.hear(l);
    if (l.agent) ask = { ...ask, agentId: l.agent, model: l.model ?? ask.model };
    keep(l.agent ? { agent: l.agent, model: l.model } : {});
  };
  const finish = (end: End) => {
    // Out of turns or money just after a test that went well isn't cut off: that is as good as it would have been.
    const whole = end.end === "done" && !end.note && (!wrap || bench.passed);
    let { build } = bench;
    if (build && !whole && !bench.passed) build = { ...build, rough: true };
    // The files were left as they were, but now it's known that they work.
    else if (!build && base.rough && whole && bench.passed) build = { files: fixed.files };
    const r = log.result(end, !!build);
    if (spentUp && end.end === "done" && bench.build && !bench.passed) r.note = [r.note, LIMIT].filter(Boolean).join(" ");
    return { ...r, cost, ...(build ? { build } : {}) };
  };

  for (;;) {
    spentUp ||= !wrap && turns.length > 0 && left() <= 0;
    wrap ||= bench.stuck || turns.length >= LIMITS.turns - 1 || cost >= MOST_USD || left() <= 0 || (turns.length > 0 && tooBig(turns, [ask, fixed]));
    back = log.mark();
    const end = await post({ ...ask, build: { ...fixed, steps: turns, spent: cost, wrap, again } }, hear, signal);
    if (end.cost > cost) on.spent((cost = end.cost));
    if (end.end === "turn") {
      log.said();
      keep();
      const tools = await load().catch(() => null);
      if (!tools) return finish({ end: "failed", why: "Part of Wayfold didn’t load. Reload the page, then try again.", cost });
      const results = await bench.turn(end.content, tools.work, keep, signal);
      if (signal.aborted) return finish({ end: "stopped", cost });
      turns = [...(end.lost ? turns.map(withoutThinking) : turns), { content: end.content, results }];
      [again, drops] = [false, 0];
      log.show({ k: "thinking" });
    } else if (end.end === "failed" && end.dropped && call && drops < 2) {
      // Nothing from that turn was done, so the same request can go again, once the connection has had a moment.
      await pause(1000 * ++drops, signal);
      if (signal.aborted) return finish({ end: "stopped", cost });
      back();
    } else if (end.end === "long" && !again && cost <= MOST_USD / 2) {
      again = true;
      back();
    } else return finish(end);
  }
}

/** Where the files are worked on. It does what Claude asks for, one thing after another, and answers it. */
class Bench {
  build?: Build; // the files so far, once one has changed
  passed = false; // the last thing done was a test that went well
  stuck = false; // going on would only repeat itself
  private files: AppFile[];
  private missed = 0; // edits in a row that didn't fit
  private seen = new Map<string, number>(); // how many tests ended in the same problem

  constructor(
    private given: AppFile[],
    private older: BuildArgs["older"],
    private log: Log,
    private run: (files: AppFile[], call: Extract<Call, { name: "run_app" }>, onStep: (n: number, say: string) => void) => Promise<RunEnd | null>,
  ) {
    this.files = given;
  }

  /** Answers every call in a turn. `done` hears after each, so a closed tab loses as little as possible. */
  async turn(content: Block[], work: typeof Work, done: () => void, signal: AbortSignal): Promise<Result[]> {
    const results: Result[] = [];
    let unsaved = false; // a change in this turn didn't go in, so a test would try the wrong thing
    for (const { type, id = "", name, input } of content) {
      if (type !== "tool_use" || signal.aborted) continue;
      const call = readCall(name, input);
      let out: { text: string; error?: boolean } | null;
      if (typeof call === "string") out = { text: call, error: true };
      else if (call.name !== "run_app") out = this.change(call, work(this.files, call, this.missed, this.older));
      else if (unsaved) out = { text: "Not run, because a change just before it wasn’t saved.", error: true };
      else out = await this.test(call);
      if (!out) break; // Stop was pressed
      if (out.error && /^(write|edit)/.test(toolName(name) ?? "")) unsaved = true;
      results.push({ id, text: out.text, ...(out.error ? { error: true } : {}) });
      if (this.files !== (this.build?.files ?? this.given)) this.build = { files: this.files };
      done();
    }
    return results;
  }

  private change(call: FileCall, w: Worked): Worked {
    const { path } = call;
    const was = this.files.find((f) => f.path === path)?.text ?? "";
    const bad = w.bad ? { bad: w.bad } : {};
    this.files = w.files;
    if (call.name === "read_file") {
      if (!w.error) this.log.add({ k: "read", path, ...(call.version ? { version: call.version } : {}) });
      return w;
    }
    this.passed = false;
    if (w.error) this.log.add({ k: "missed", path });
    else if (call.name === "write_file") this.log.add({ k: "wrote", path, lines: linesOf(call.content).length, ...bad });
    else this.log.add({ k: "edited", path, ...inShort(was, w.files.find((f) => f.path === path)!.text), ...bad });
    if (!w.error) this.missed = 0;
    else if (call.name === "edit_file" && ++this.missed >= 5) this.stuck = true;
    return w;
  }

  private async test(call: Extract<Call, { name: "run_app" }>): Promise<RunEnd | null> {
    const of = call.actions.length;
    this.log.show({ k: "running", n: 0, of, say: "Starting the app" });
    const r = await this.run(this.files, call, (n, say) => this.log.show({ k: "running", n, of, say }));
    if (!r) return null;
    this.passed = r.ok;
    this.log.add({ k: "ran", ok: r.ok, tried: r.tried, ...(r.problem ? { problem: r.problem } : {}), ...(r.problem && exact(r.detail) ? { detail: r.detail!.slice(0, 300) } : {}) });
    if (r.detail) {
      const same = r.detail.replace(/\d+/g, "#"); // the line moves as the file changes
      const times = (this.seen.get(same) ?? 0) + 1;
      this.seen.set(same, times);
      if (times >= 4) this.stuck = true; // the first sight of it, and three fixes that didn't help
    }
    return r;
  }
}

/** Shows a file while Claude is writing it. */
class Writing {
  private raw = "";
  private shown = 0;

  constructor(private tool: string, private log: Log) {
    if (/write|edit/i.test(tool)) this.more("");
    else log.show({ k: "thinking" });
  }

  more(piece: string) {
    this.raw += piece;
    if (!/write|edit/i.test(this.tool) || Date.now() - this.shown < 60) return; // reading it again for every piece would be slow
    this.shown = Date.now();
    this.log.show({ k: "writing", ...peek(this.raw), ...(/edit/i.test(this.tool) ? { edit: true } : {}) });
  }
}

/** The file being written, from the part of the call that has arrived. Only for showing: it is never saved or run. */
export function peek(raw: string): { path: string; text: string; edits?: Edit[] } {
  /** The words that start after `from`, as far as they have come, and where they end. */
  const words = (from: number) => {
    const colon = from < 0 ? -1 : raw.indexOf(":", from);
    const start = colon < 0 ? 0 : raw.indexOf('"', colon) + 1;
    if (!start) return { text: "", whole: false, end: raw.length };
    let end = start;
    while (end < raw.length && raw[end] !== '"') {
      const step = raw[end] !== "\\" ? 1 : raw[end + 1] === "u" ? 6 : 2;
      if (end + step > raw.length) break; // the rest of this character is still to come
      end += step;
    }
    return { text: JSON.parse(`"${raw.slice(start, end)}"`) as string, whole: raw[end] === '"', end: end + 1 };
  };
  try {
    const path = words(raw.indexOf('"path"'));
    const edits: Edit[] = [];
    for (let at = raw.indexOf('"edits"'); at >= 0; ) {
      const find = words(raw.indexOf('"find"', at));
      const put = raw.indexOf('"replace"', find.end);
      if (!find.whole || put < 0) break;
      const replace = words(put);
      edits.push({ find: find.text, replace: replace.text });
      at = replace.whole ? replace.end : -1;
    }
    return { path: path.whole ? path.text : "", text: edits.at(-1)?.replace ?? words(raw.lastIndexOf('"content"')).text, ...(edits.length ? { edits } : {}) };
  } catch {
    return { path: "", text: "" }; // it isn't JSON; the check at the end of the turn says so
  }
}

/** Whether this kind of help could be the one that builds. The server has the last word. */
const mayBuild = ({ agentId, thinking }: Ask) => agentId === "auto" || thinking === "build" || AGENTS[agentId].method === "build";

/** An older answer without the page in it: the files go with the request on their own. */
function withoutCode(m: Outgoing): Outgoing {
  const app = m.role === "assistant" ? findApp(m.content) : null;
  return app?.done ? { ...m, content: [app.before, app.after].filter(Boolean).join("\n\n") || "The app is ready." } : m;
}

const withoutThinking = (t: Turn): Turn => ({ ...t, content: t.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking") });

/** An old app can be bigger than what the tools work with. */
const fits = (files: AppFile[]) => files.every((f) => f.text.length <= LIMITS.file) && files.reduce((n, f) => n + f.text.length, 0) <= LIMITS.all;

function tooBig(turns: Turn[], rest: unknown[]): boolean {
  const steps = JSON.stringify(turns);
  return steps.length > MOST_STEPS || new Blob([steps, JSON.stringify(rest)]).size > MOST_SENT;
}

/** The date here, as 2026-12-28. */
function today(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((go) => {
    const timer = setTimeout(go, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), go()), { once: true });
  });
