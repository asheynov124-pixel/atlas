// Colours for code, in the few languages people meet here. Small on purpose: comments, strings, numbers, keywords and
// names being called. Anything it doesn't know stays plain, and it never changes a character.

export type Bit = [kind: "" | "c" | "s" | "n" | "k" | "f" | "t" | "a", text: string]; // comment, string, number, keyword, call, tag, attribute

const JS = "const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|super|this|import|export|from|default|async|await|try|catch|finally|throw|typeof|instanceof|in|of|delete|void|yield|null|undefined|true|false|static|get|set|type|interface|enum|as|implements|public|private|readonly";
const PY = "def|return|if|elif|else|for|while|break|continue|class|import|from|as|with|try|except|finally|raise|lambda|yield|global|nonlocal|pass|in|is|not|and|or|None|True|False|async|await|self|assert|del";
const SH = "if|then|else|elif|fi|for|while|do|done|case|esac|function|in|return|export|local|cd|echo|sudo";
const SQL = "select|from|where|and|or|not|in|is|null|join|left|right|inner|outer|on|group|by|order|having|limit|insert|into|values|update|set|delete|create|table|alter|drop|as|distinct|union|case|when|then|else|end|like|between|desc|asc";

const NUM = String.raw`\b(?:0x[\da-f]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)[a-z%]*\b`;
const words = (list: string) => String.raw`\b(?:${list})\b`;
const rules = (c: string, s: string, k: string, flags = "gi") => new RegExp(`(${c})|(${s})|(${NUM})|(${words(k)})|(${String.raw`[A-Za-z_$][\w$]*(?=\s*\()`})`, flags);
const QUOTES = String.raw`"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?`;
const RULES: Record<string, RegExp> = {
  js: rules(String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`, QUOTES + "|`(?:\\\\.|[^`\\\\])*`?", JS, "g"),
  py: rules("#[^\\n]*", String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|` + QUOTES, PY, "g"),
  sh: rules("(?<![\\w$])#[^\\n]*", QUOTES, SH, "g"),
  sql: rules(String.raw`--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`, QUOTES, SQL),
};
const CSS = new RegExp(String.raw`(\/\*[\s\S]*?(?:\*\/|$))|(${QUOTES})|(#[\da-f]{3,8}\b|-?\b\d*\.?\d+(?:[a-z]+|%)?)|(@[\w-]+|![a-z]+)|([\w-]+(?=\())|()|((?<![\w-])--[\w-]+|[a-z-]+(?=\s*:[^;{]*[;}\n]))`, "gi");
const KINDS = ["", "c", "s", "n", "k", "f", "t", "a"] as const;

const ALIAS: Record<string, string> = { javascript: "js", jsx: "js", ts: "js", tsx: "js", typescript: "js", mjs: "js", json: "js", java: "js", c: "js", cpp: "js", go: "js", rust: "js", swift: "js", kotlin: "js", php: "js", python: "py", ruby: "py", yaml: "py", yml: "py", bash: "sh", shell: "sh", zsh: "sh", htm: "html", xml: "html", svg: "html", vue: "html", scss: "css", less: "css" };
export const langOf = (path: string) => /\.([a-z]+)$/i.exec(path)?.[1].toLowerCase() ?? path.toLowerCase();

function run(re: RegExp, code: string, out: Bit[]) {
  let at = 0;
  for (const m of code.matchAll(re)) {
    if (!m[0]) continue;
    if (m.index > at) out.push(["", code.slice(at, m.index)]);
    out.push([KINDS[m.slice(1).findIndex((g) => g !== undefined) + 1] ?? "", m[0]]);
    at = m.index + m[0].length;
  }
  if (at < code.length) out.push(["", code.slice(at)]);
}

/** A page: tags by themselves, and what's inside style and script in their own languages. */
function page(code: string, out: Bit[]) {
  const re = /(<!--[\s\S]*?(?:-->|$))|(<\/?)([a-z!][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)(\/?>|$)/gi;
  let at = 0;
  for (let m = re.exec(code); m; m = re.exec(code)) {
    if (m.index > at) out.push(["", code.slice(at, m.index)]);
    if (m[1]) out.push(["c", m[1]]);
    else {
      out.push(["", m[2]], ["t", m[3]]);
      let a = 0;
      for (const x of m[4].matchAll(/([\w:@-]+)|(=\s*)("[^"]*"|'[^']*'|[^\s>]+)/g)) {
        if (x.index > a) out.push(["", m[4].slice(a, x.index)]);
        if (x[1]) out.push(["a", x[1]]);
        else out.push(["", x[2]], ["s", x[3]]);
        a = x.index + x[0].length;
      }
      out.push(["", m[4].slice(a) + m[5]]);
    }
    at = re.lastIndex;
    const inner = m[2] === "<" && /^(style|script)$/i.exec(m[3] ?? "")?.[1].toLowerCase();
    if (inner && m[5] === ">") {
      const end = code.slice(at).search(new RegExp(`</${inner}`, "i"));
      const body = end < 0 ? code.slice(at) : code.slice(at, at + end);
      run(inner === "style" ? CSS : RULES.js, body, out);
      at += body.length;
      re.lastIndex = at;
    }
    if (!m[0]) break;
  }
  if (at < code.length) out.push(["", code.slice(at)]);
}

const MOST = 60_000; // longer than this and colouring it would be felt

/** Code in coloured pieces. Joined back together they are exactly what went in. */
export function highlight(code: string, lang = ""): Bit[] {
  const l = ALIAS[lang] ?? lang;
  if (code.length > MOST || !(l === "html" || l === "css" || RULES[l])) return [["", code]];
  const out: Bit[] = [];
  if (l === "html") page(code, out);
  else run(l === "css" ? CSS : RULES[l], code, out);
  return out;
}

/** The same, a line at a time. */
export function highlightLines(code: string, lang = ""): Bit[][] {
  const lines: Bit[][] = [[]];
  for (const [k, text] of highlight(code, lang)) {
    text.split("\n").forEach((part, i) => {
      if (i) lines.push([]);
      if (part) lines[lines.length - 1].push([k, part]);
    });
  }
  return lines;
}
