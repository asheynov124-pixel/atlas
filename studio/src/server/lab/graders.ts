import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../config.js';
import { execIn } from '../agent/tools/shell.js';
import { completeJson, resolveModel } from '../llm/index.js';
import { extractJson, id } from '../util.js';

/**
 * Graders turn (case, output) into a score in [0, 1] plus a reason. Partial credit where it
 * is meaningful (lists, JSON fields), binary where it isn't (exact, regex).
 */
export type GraderKind = 'exact' | 'contains' | 'regex' | 'json_match' | 'llm_judge' | 'js';

export interface EvalCase {
  id: string;
  input: string;
  expected?: any;
  rubric?: string;
  grader: GraderKind;
  graderArg?: string;
  weight?: number;
}

export interface Grade {
  score: number;
  reason: string;
  cost?: number;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

function toList(v: any): string[] {
  if (Array.isArray(v)) return v.map(String).filter(Boolean);
  if (v == null) return [];
  return String(v)
    .split(/\n|\|/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseRegex(src: string): RegExp {
  const m = src.match(/^\/([\s\S]*)\/([gimsuy]*)$/);
  return m ? new RegExp(m[1], m[2]) : new RegExp(src, 'i');
}

/** Count matching leaves of `expected` found in `actual` (deep subset). */
export function subsetScore(expected: any, actual: any): { hit: number; total: number; misses: string[] } {
  const misses: string[] = [];
  let hit = 0;
  let total = 0;
  const walk = (e: any, a: any, at: string) => {
    if (e !== null && typeof e === 'object') {
      if (Array.isArray(e)) {
        e.forEach((item, i) => {
          // For arrays, accept the item anywhere in the actual array.
          if (item !== null && typeof item === 'object') walk(item, Array.isArray(a) ? a[i] : undefined, `${at}[${i}]`);
          else {
            total++;
            if (Array.isArray(a) && a.some((x) => looseEq(x, item))) hit++;
            else misses.push(`${at}[${i}]`);
          }
        });
      } else {
        for (const k of Object.keys(e)) walk(e[k], a && typeof a === 'object' ? a[k] : undefined, at ? `${at}.${k}` : k);
      }
      return;
    }
    total++;
    if (looseEq(a, e)) hit++;
    else misses.push(at || '(root)');
  };
  walk(expected, actual, '');
  return { hit, total, misses };
}

function looseEq(a: any, b: any) {
  if (typeof a === 'string' && typeof b === 'string') return norm(a) === norm(b);
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));
  return a === b || String(a) === String(b);
}

async function jsGrade(src: string, output: string, c: EvalCase): Promise<Grade> {
  const dir = path.join(paths.scratch, 'graders');
  fs.mkdirSync(dir, { recursive: true });
  const file = `grader_${id()}.mjs`;
  // The user's code runs in its own Node process with a timeout — never in the server process.
  const script = `
const src = ${JSON.stringify(src)};
let fn;
try { fn = (0, eval)('(' + src + ')'); if (typeof fn !== 'function') throw new Error('not a function'); }
catch { fn = new Function('output', 'testCase', src); }
let data = '';
process.stdin.on('data', (d) => (data += d));
process.stdin.on('end', async () => {
  const { output, testCase } = JSON.parse(data);
  try {
    const r = await fn(output, testCase);
    process.stdout.write(JSON.stringify({ result: r }));
  } catch (e) {
    process.stdout.write(JSON.stringify({ error: String(e && e.message || e) }));
  }
});`;
  fs.writeFileSync(path.join(dir, file), script);
  try {
    const r = await execIn(dir, `node ${file}`, { timeoutMs: 5000, stdin: JSON.stringify({ output, testCase: c }) });
    if (r.timedOut) return { score: 0, reason: 'Grader timed out (5s limit)' };
    let parsed: any;
    try {
      parsed = JSON.parse(r.stdout.trim().split('\n').pop() ?? '');
    } catch {
      return { score: 0, reason: `Grader produced no result. ${r.stderr.slice(0, 300)}` };
    }
    if (parsed.error) return { score: 0, reason: `Grader threw: ${parsed.error}` };
    const v = parsed.result;
    if (typeof v === 'boolean') return { score: v ? 1 : 0, reason: v ? 'Grader returned true' : 'Grader returned false' };
    if (typeof v === 'number' && Number.isFinite(v)) return { score: Math.max(0, Math.min(1, v)), reason: `Grader returned ${v}` };
    if (v && typeof v === 'object' && typeof v.score === 'number') return { score: Math.max(0, Math.min(1, v.score)), reason: String(v.reason ?? `Grader returned ${v.score}`) };
    return { score: 0, reason: `Grader must return a number or boolean, got ${JSON.stringify(v)}` };
  } finally {
    fs.rmSync(path.join(dir, file), { force: true });
  }
}

export async function llmJudge(input: string, output: string, rubric: string, expected?: any, model?: string, signal?: AbortSignal): Promise<Grade> {
  const { data, usage } = await completeJson<{ score: number; reason: string }>({
    model: resolveModel(model ?? 'verifier'),
    system:
      'You are a strict, fair evaluator. Grade the RESPONSE against the RUBRIC. Do not reward length or confidence; reward correctness and faithfulness to the rubric. Reply as JSON: {"score": number between 0 and 1, "reason": "one or two sentences"}.',
    messages: [
      {
        role: 'user',
        parts: [
          {
            type: 'text',
            text: `TASK INPUT:\n${input}\n\nRUBRIC:\n${rubric || 'Is the response correct, complete and well-supported?'}\n${expected !== undefined && expected !== '' ? `\nREFERENCE ANSWER:\n${typeof expected === 'string' ? expected : JSON.stringify(expected)}\n` : ''}\nRESPONSE:\n${output}`,
          },
        ],
      },
    ],
    maxTokens: 4000,
    effort: 'low',
    signal,
    source: 'lab:judge',
  });
  const score = Number(data?.score);
  return { score: Number.isFinite(score) ? Math.max(0, Math.min(1, score)) : 0, reason: String(data?.reason ?? ''), cost: usage.costUsd ?? 0 };
}

export async function grade(c: EvalCase, output: string, opts: { judgeModel?: string; signal?: AbortSignal } = {}): Promise<Grade> {
  const out = output ?? '';
  switch (c.grader) {
    case 'exact': {
      const ok = norm(out) === norm(String(c.expected ?? c.graderArg ?? ''));
      return { score: ok ? 1 : 0, reason: ok ? 'Exact match' : 'Output differs from the expected answer' };
    }
    case 'contains': {
      const needles = toList(c.graderArg || c.expected);
      if (!needles.length) return { score: 0, reason: 'No expected strings configured' };
      const lower = out.toLowerCase();
      const missing = needles.filter((n) => !lower.includes(n.toLowerCase()));
      const score = (needles.length - missing.length) / needles.length;
      return { score, reason: missing.length ? `Missing: ${missing.map((m) => `"${m}"`).join(', ')}` : 'Contains all expected strings' };
    }
    case 'regex': {
      const src = c.graderArg || String(c.expected ?? '');
      if (!src) return { score: 0, reason: 'No pattern configured' };
      let re: RegExp;
      try {
        re = parseRegex(src);
      } catch (e) {
        return { score: 0, reason: `Invalid regex: ${(e as Error).message}` };
      }
      const ok = re.test(out);
      return { score: ok ? 1 : 0, reason: ok ? `Matches ${src}` : `Does not match ${src}` };
    }
    case 'json_match': {
      let expected = c.expected ?? c.graderArg;
      if (typeof expected === 'string') {
        try {
          expected = JSON.parse(expected);
        } catch {
          return { score: 0, reason: 'Expected value is not valid JSON' };
        }
      }
      let actual: any;
      try {
        actual = extractJson(out);
      } catch {
        return { score: 0, reason: 'Output is not valid JSON' };
      }
      const r = subsetScore(expected, actual);
      return { score: r.total ? r.hit / r.total : 1, reason: r.misses.length ? `Mismatched: ${r.misses.slice(0, 8).join(', ')}` : 'All expected fields match' };
    }
    case 'llm_judge':
      return llmJudge(c.input, out, c.rubric ?? c.graderArg ?? '', c.expected, opts.judgeModel, opts.signal);
    case 'js':
      if (!c.graderArg) return { score: 0, reason: 'No grader function configured' };
      return jsGrade(c.graderArg, out, c);
    default:
      return { score: 0, reason: `Unknown grader "${(c as any).grader}"` };
  }
}
