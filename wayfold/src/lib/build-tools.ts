// Chassis's four tools, their limits, and the check on what Claude sends to them. Shared by the browser and the server.
export type { AppFile } from "./work";

export const LIMITS = { path: 80, files: 12, file: 120_000, all: 300_000, edits: 20, actions: 25, result: 60_000, turns: 16 };
export type ToolName = "write_file" | "edit_file" | "read_file" | "run_app";

const DO = ["tap", "type", "choose", "press", "wait", "see", "not_see"] as const;
/** One step of a test. */
export type Action = { do: (typeof DO)[number]; target?: string; text?: string; near?: string; ms?: number };

const path = { type: "string", description: "A plain relative path such as index.html or app.js. Letters, digits, dot, dash, underscore and slash only." };

export const TOOLS = [
  {
    name: "write_file",
    description:
      "Create a file, or replace one completely. Use it for a new file, or when most of a file changes; for anything smaller use edit_file. Send the whole file every time: nothing is kept from the old version. HTML and JavaScript are checked for syntax as they are saved, and the result gives the line count or the first syntax error with its line. A file holds at most 120,000 characters, but keep each one under about 400 lines: split a bigger app into index.html, styles.css and app.js.",
    input_schema: {
      type: "object",
      properties: { path, content: { type: "string", description: "Everything in the file." } },
      required: ["path", "content"],
      additionalProperties: false,
    },
  },
  {
    name: "edit_file",
    description:
      "Change parts of a file by exact find and replace. Each find must copy the file as it is now, character for character, including spaces and line breaks, and must appear there exactly once: add a neighbouring line to make it unique, or set all to true to change every match. Edits run in order, each on the result of the one before. If any edit fails, none is saved, and the result says which one failed and shows the closest text in the file. Put all your changes to one file in one call.",
    input_schema: {
      type: "object",
      properties: {
        path,
        edits: {
          type: "array",
          description: "1 to 20 changes.",
          items: {
            type: "object",
            properties: {
              find: { type: "string", description: "Text that is in the file now. Never empty." },
              replace: { type: "string", description: "What goes in its place. Empty deletes the text." },
              all: { type: "boolean", description: "Change every match instead of exactly one. Off unless you set it." },
            },
            required: ["find", "replace"],
            additionalProperties: false,
          },
        },
      },
      required: ["path", "edits"],
      additionalProperties: false,
    },
  },
  {
    name: "read_file",
    description:
      "Read a file with line numbers. The numbers and the bar after them aren't part of the file, so leave them out of edit_file. The files you wrote or were given in this conversation are already in front of you, so use this only after an edit failed, for a file listed without its text, or to look at an older version of the app.",
    input_schema: {
      type: "object",
      properties: {
        path,
        from: { type: "integer", description: "First line to show. 1 if left out." },
        to: { type: "integer", description: "Last line to show. The end if left out; at most 800 lines come back." },
        version: { type: "integer", description: "An older version's number. The current files if left out." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "run_app",
    description:
      "Start the app fresh from index.html in a locked phone-sized frame, do the listed actions in order, and report what happened: errors with file and line, console output, how each action went, and what is on screen at the end. With no actions it only starts the app. Every run starts over, so list every step needed to reach what you're testing. It runs after the writes and edits that come before it in the same turn, so you can write and run in one go. It can't drag, swipe, play sound, use the network or judge how the design looks, and it doesn't touch the user's saved data.",
    input_schema: {
      type: "object",
      properties: {
        actions: {
          type: "array",
          description: "0 to 25 steps, as a real person would do them.",
          items: {
            type: "object",
            properties: {
              do: {
                type: "string",
                enum: DO,
                description:
                  "tap a button, link, checkbox or anything else you can press (target). type into a field, replacing what's there (target, text). choose an option in a drop-down (target, text). press a key such as Enter, Escape or ArrowLeft where the cursor is (text). wait some time (ms, up to 5000). see checks that text is on screen, waiting up to 2 seconds for it (text). not_see checks that it isn't (text).",
              },
              target: { type: "string", description: "The visible text, label or placeholder of the thing to use. When it has none, css: and a selector, such as css:.cell:nth-child(3)." },
              text: { type: "string", description: "The words to type, choose or look for, or the key to press." },
              near: { type: "string", description: "Text in the same row or card, to pick one of several matches." },
              ms: { type: "integer", description: "For wait: thousandths of a second." },
            },
            required: ["do"],
            additionalProperties: false,
          },
        },
        saved: { type: "boolean", description: "Start with a copy of what the user has saved in this app, to check a change keeps their data working. The screen isn't shown to you then, because it's theirs; see and not_see still work." },
      },
      required: [],
      additionalProperties: false,
    },
  },
] as const;

const NAMES: ToolName[] = TOOLS.map((t) => t.name);

/** The tool Claude meant: case and dashes don't matter. Null when it isn't one of ours. */
export function toolName(x: unknown): ToolName | null {
  const s = String(x).replace(/([a-z])([A-Z])/g, "$1_$2").replace(/-/g, "_").toLowerCase();
  return NAMES.find((n) => n === s) ?? null;
}

/** A plain relative path: nothing hidden, nothing that climbs out of the app. */
export const goodPath = (p: unknown): p is string =>
  typeof p === "string" && p.length <= LIMITS.path && /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/.test(p);

export type Call =
  | { name: "write_file"; path: string; content: string }
  | { name: "edit_file"; path: string; edits: { find: string; replace: string; all?: boolean }[] }
  | { name: "read_file"; path: string; from?: number; to?: number; version?: number }
  | { name: "run_app"; actions: Action[]; saved: boolean };

type Fields = Record<string, unknown>;
const isObject = (x: unknown): x is Fields => !!x && typeof x === "object" && !Array.isArray(x);

// Names other tools use for the same thing. Claude slips into them now and then.
const ALSO: Record<string, string> = {
  file_path: "path",
  filename: "path",
  file: "path",
  file_text: "content",
  text: "content",
  old_string: "find",
  old_str: "find",
  new_string: "replace",
  new_str: "replace",
  replace_all: "all",
};
function renamed(o: Fields, known: string[]): Fields {
  const right = (k: string) => (!known.includes(k) && known.includes(ALSO[k]) && !(ALSO[k] in o) ? ALSO[k] : k);
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [right(k), v]));
}
const unix = (text: string) => text.replace(/\r\n/g, "\n");

/** What is wrong with one step of a test, or nothing. */
function badStep(a: unknown): string | undefined {
  if (!isObject(a) || !DO.some((d) => d === a.do)) return `needs do to be one of ${DO.join(", ")}`;
  const has = (k: string) => typeof a[k] === "string" && a[k].trim() !== "";
  if (["tap", "type", "choose"].includes(String(a.do)) && !has("target")) return `(${a.do}) needs a target`;
  // Typing nothing is fine: it empties a field.
  if (a.do === "type" ? typeof a.text !== "string" : a.do !== "tap" && a.do !== "wait" && !has("text")) return `(${a.do}) needs text`;
  if (["target", "text", "near"].some((k) => a[k] !== undefined && typeof a[k] !== "string")) return `(${a.do}) needs target, text and near to be words`;
  if (a.ms !== undefined && !(typeof a.ms === "number" && a.ms >= 0)) return `(${a.do}) needs ms to be a number`;
}

/** Claude's input, checked against the shapes above. A string is what went wrong, written for Claude. */
export function readCall(rawName: unknown, input: unknown): Call | string {
  const name = toolName(rawName);
  if (!name) return `There is no tool called ${String(rawName).slice(0, 60)}. The tools are ${NAMES.join(", ")}.`;
  if (!isObject(input)) return `${name} needs an object with its parameters.`;
  const known = Object.keys(TOOLS.find((t) => t.name === name)!.input_schema.properties);
  const v = renamed(input, known);
  const extra = Object.keys(v).find((k) => !known.includes(k));
  if (extra !== undefined) return `${name} has no parameter called ${extra.slice(0, 40)}. It takes ${known.join(", ")}. Nothing was done.`;

  if (name === "run_app") {
    const actions = v.actions ?? [];
    if (!Array.isArray(actions) || actions.length > LIMITS.actions) return `actions must be a list of at most ${LIMITS.actions} steps. The app wasn't run.`;
    for (const [i, a] of actions.entries()) {
      const bad = badStep(a);
      if (bad) return `Step ${i + 1} ${bad}. The app wasn't run.`;
    }
    return { name, actions, saved: v.saved === true };
  }

  const path = v.path;
  if (!goodPath(path)) return `${JSON.stringify(path ?? "").slice(0, 90)} isn't a path this can use. Use a plain relative path such as index.html or js/app.js. Nothing was saved.`;
  if (name === "write_file") {
    if (typeof v.content !== "string") return "content is missing, so nothing was saved. Send the whole file as content.";
    return { name, path, content: unix(v.content) };
  }
  if (name === "read_file") {
    const { from, to, version } = v as { from?: number; to?: number; version?: number };
    if ([from, to, version].some((n) => n !== undefined && !(Number.isInteger(n) && n > 0))) return "from, to and version must be whole numbers from 1.";
    return { name, path, from, to, version };
  }
  if (!Array.isArray(v.edits) || !v.edits.length || v.edits.length > LIMITS.edits) return `edits must be a list of 1 to ${LIMITS.edits} changes. Nothing was saved.`;
  const edits = [];
  for (const [i, e] of v.edits.entries()) {
    const x = isObject(e) ? renamed(e, ["find", "replace", "all"]) : {};
    if (typeof x.find !== "string" || !x.find || typeof x.replace !== "string") return `Edit ${i + 1} needs find (not empty) and replace. Nothing was saved.`;
    edits.push({ find: unix(x.find), replace: unix(x.replace), all: x.all === true });
  }
  return { name, path, edits };
}
