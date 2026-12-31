// The server's side of a build: checks what the browser sends back, and puts the conversation with Claude together again.
import type { BetaContentBlock, BetaContentBlockParam, BetaMessageParam, BetaTextBlockParam, BetaTool } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { LIMITS, TOOLS, goodPath, toolName } from "./build-tools";
import type { AppFile } from "./work";

/** One finished turn: what Claude wrote, and what its tools answered. */
export type Step = { content: BetaContentBlockParam[]; results: { id: string; text: string; error: boolean }[] };

/** A build so far, as the browser holds it between turns. */
export type BuildSoFar = {
  id: string;
  day: string; // the user's date when they pressed send
  files: AppFile[]; // as they were before this message
  version: number; // which version those are; 0 for a new app
  latest?: number; // the newest there is, when the user went back to an older one
  rough: boolean; // the last build was cut off
  steps: Step[];
  spent: number; // dollars
  wrap: boolean; // the last turn: words only
  again: boolean; // the last try was too long: allow a longer one
};

const MOST_STEPS = 1_500_000; // characters. The host refuses a request over 4.5 MB.
const MOST_SPENT = 0.75; // dollars, after which there is one more turn to say how it stands

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isText = (x: unknown, most: number, least = 0): x is string => typeof x === "string" && x.length <= most && x.length >= least;

// The blocks Claude can write in a build. Any other is refused, not dropped: a block missing from the middle would make
// the thinking after it invalid.
const BLOCKS: Record<string, (b: Record<string, unknown>) => boolean> = {
  thinking: (b) => isText(b.thinking, 400_000) && isText(b.signature, 1_000_000, 1),
  redacted_thinking: (b) => isText(b.data, 1_000_000, 1),
  text: (b) => isText(b.text, 400_000, 1),
  tool_use: (b) => isText(b.id, 100, 1) && /^[A-Za-z0-9_-]+$/.test(b.id) && isText(b.name, 128, 1) && isObject(b.input),
  fallback: (b) => isObject(b.from) && isObject(b.to),
};
const goodBlock = (b: unknown): b is BetaContentBlockParam => isObject(b) && !("cache_control" in b) && Object.hasOwn(BLOCKS, String(b.type)) && BLOCKS[String(b.type)](b);

function readFiles(x: unknown): AppFile[] | string {
  if (!Array.isArray(x) || x.length > LIMITS.files) return "files";
  const files: AppFile[] = [];
  for (const f of x) {
    if (!isObject(f) || !goodPath(f.path) || !isText(f.text, LIMITS.file) || files.some((y) => y.path === f.path)) return "a file";
    files.push({ path: f.path, text: f.text });
  }
  return files.reduce((n, f) => n + f.text.length, 0) > LIMITS.all ? "files are too big" : files;
}

/** Every tool Claude used has to be answered, once. `ids` holds the ones used so far in the build. */
function readStep(x: unknown, ids: Set<string>): Step | string {
  if (!isObject(x) || !Array.isArray(x.content) || x.content.length > 80 || !Array.isArray(x.results)) return "a step";
  if (!x.content.every(goodBlock)) return "a block in a step";
  const content: BetaContentBlockParam[] = x.content; // these go on exactly as they came
  const answers: unknown[] = x.results;
  const results: Step["results"] = [];
  for (const b of content) {
    if (b.type !== "tool_use") continue;
    if (ids.has(b.id)) return "a tool id used twice";
    ids.add(b.id);
    const r = answers.find((y) => isObject(y) && y.id === b.id);
    if (!isObject(r) || !isText(r.text, LIMITS.result, 1)) return "a tool without its result";
    if (!toolName(b.name) && r.error !== true) return "a tool that isn't ours";
    results.push({ id: b.id, text: r.text, error: r.error === true });
  }
  return results.length && results.length === answers.length ? { content, results } : "results that don't match the tools";
}

/** Null when the browser sent no build. A string says what is wrong with it. */
export function readBuild(x: unknown, now = Date.now()): BuildSoFar | null | string {
  if (x === undefined || x === null) return null;
  if (!isObject(x)) return "not an object";
  const { id, day, version, latest, spent } = x;
  if (!isText(id, 64, 8) || !/^[A-Za-z0-9-]+$/.test(id)) return "id";
  if (!isText(day, 10) || !/^\d{4}-\d\d-\d\d$/.test(day) || !(Math.abs(noon(day).getTime() - now) < 48 * 3600_000)) return "day";
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0 || version > 9999) return "version";
  if (typeof spent !== "number" || !(spent >= 0 && spent < 1000)) return "spent";
  const files = readFiles(x.files);
  if (typeof files === "string") return files;
  if (!Array.isArray(x.steps) || x.steps.length > LIMITS.turns || JSON.stringify(x.steps).length > MOST_STEPS) return "steps";
  const steps: Step[] = [];
  const ids = new Set<string>();
  for (const s of x.steps) {
    const step = readStep(s, ids);
    if (typeof step === "string") return step;
    steps.push(step);
  }
  // Whatever the browser says, the last turn is for words.
  const wrap = x.wrap === true || steps.length >= LIMITS.turns - 1 || spent >= MOST_SPENT;
  const back = Number.isInteger(latest) && (latest as number) > version && (latest as number) <= 9999 && version > 0;
  return { id, day, files, version, ...(back ? { latest: latest as number } : {}), steps, spent, wrap, again: x.again === true, rough: x.rough === true };
}

/** The middle of a day in New York, whatever the clock there. */
export const noon = (day: string) => new Date(`${day}T17:00:00Z`);

/** The steps with all the thinking taken out, for when Claude won't take it back. All of it or none. */
export const withoutThinking = (steps: Step[]): Step[] => steps.map((s) => ({ ...s, content: s.content.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking") }));

/**
 * A finished turn as the browser should keep it and send it back. Claude won't take back text with nothing in it. When
 * it declined partway and another model took over, the first one's thinking and tools mustn't be sent back or run.
 */
export function toKeep(content: BetaContentBlock[]): BetaContentBlock[] {
  const cut = content.findLastIndex((b) => b.type === "fallback");
  return content.filter((b, i) => {
    if (b.type === "text") return b.text !== "";
    return i >= cut || (b.type !== "thinking" && b.type !== "redacted_thinking" && b.type !== "tool_use");
  });
}

const SHOW = 120_000; // characters of files given in full. Past that the biggest are only listed.

/** The app's files, for Claude to read with the newest message. */
export function filesText({ files, version, latest, rough }: Pick<BuildSoFar, "files" | "version" | "latest" | "rough">): string {
  if (!files.length) return "";
  let room = SHOW;
  const smallestFirst = [...files].sort((a, b) => a.text.length - b.text.length);
  const shown = new Set(smallestFirst.filter((f) => (room -= f.text.length) >= 0));
  const kept = version === 2 ? "Version 1 is" : `Versions 1 to ${version - 1} are`;
  return [
    "<app_files>",
    [
      `These are the files as they are now, version ${Math.max(1, version)}.`,
      latest
        ? `The user went back to this version from version ${latest} and wants this one changed. What was changed after it isn't in these files, whatever was said about it earlier in the chat. Every version is kept: read_file with version opens one. What you change now becomes version ${latest + 1}.`
        : version > 1 && `${kept} kept too: read_file with version opens one, and the user can go back to one with the version picker.`,
      rough && "The last round of work on them was cut off before it was finished or checked.",
    ]
      .filter(Boolean)
      .join(" "),
    ...files.map((f) => (shown.has(f) ? `<file path="${f.path}">\n${f.text}\n</file>` : `<file path="${f.path}" lines="${f.text.split("\n").length}">Too long to show here. Use read_file.</file>`)),
    "</app_files>",
  ].join("\n");
}

const cache_control = { type: "ephemeral" as const };

/**
 * The whole conversation for one turn: the chat so far, the files with the newest message, then each step and its
 * results. From one turn to the next it only grows, or Claude's thinking wouldn't be valid and nothing would be cached.
 */
export function conversation(history: BetaMessageParam[], build: BuildSoFar): BetaMessageParam[] {
  const said = history[history.length - 1].content;
  const files = filesText(build);
  const asked: BetaContentBlockParam[] = files ? [{ type: "text", text: files }] : [];
  if (typeof said === "string") asked.push({ type: "text", text: said });
  else if (said) asked.push(...said);
  asked.push({ ...(asked.pop() as BetaTextBlockParam), cache_control });
  const last = build.steps.length - 1;
  return [
    ...history.slice(0, -1),
    { role: "user", content: asked },
    ...build.steps.flatMap(({ content, results }, i): BetaMessageParam[] => [
      { role: "assistant", content },
      {
        role: "user", // results only: words after them can make Claude stop early
        content: results.map((r, j) => ({
          type: "tool_result",
          tool_use_id: r.id,
          content: r.text,
          ...(r.error && { is_error: true }),
          ...(i === last && j === results.length - 1 && { cache_control }),
        })),
      },
    ]),
  ];
}

/** The tools as Claude gets them. `smooth` asks for a file's text as it is written, not all at once at the end. */
export const buildTools = (smooth: boolean): BetaTool[] =>
  TOOLS.map((t) => ({ ...(t as unknown as BetaTool), ...(smooth && (t.name === "write_file" || t.name === "edit_file") && { eager_input_streaming: true }) }));
