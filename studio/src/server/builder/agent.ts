import fs from 'node:fs';
import path from 'node:path';
import { all, get, run as dbRun } from '../db.js';
import { startRun, type RunHandle } from '../hub.js';
import { runAgent, newBudget, type AgentEvent, type AgentOptions, type AgentResult, type Tool } from '../agent/loop.js';
import { fsTools, walk } from '../agent/tools/fs.js';
import { shellTool } from '../agent/tools/shell.js';
import { webTools } from '../agent/tools/web.js';
import { skillTools, skillsPrompt } from '../agent/skills.js';
import { runClaudeCode, runCodex } from '../agent/engines/external.js';
import { getSettings } from '../settings.js';
import { chosenModel, isLimit, plainError, resolveModel, switchNote, type Msg, type Part } from '../llm/index.js';
import { currentPurse } from '../llm/purse.js';
import { HttpError, id, truncate } from '../util.js';
import { bundleProject, formatErrors, type BundleResult } from './bundler.js';
import { createCheckpoint, getProject, projectDir, touchProject, updateProject, type Project } from './projects.js';

export type BuildMode = 'plan' | 'build';
export type Engine = 'atlas' | 'claude-code' | 'codex';

export interface PlanStep {
  title: string;
  details?: string;
  status: 'pending' | 'in_progress' | 'done' | 'skipped';
}
export interface Plan {
  title: string;
  summary: string;
  steps: PlanStep[];
  questions?: string[];
  approved?: boolean;
}

export interface TurnInput {
  prompt: string;
  mode: BuildMode;
  model?: string;
  engine?: Engine;
  images?: { mediaType: string; data: string }[];
  /** Assistant message id holding an approved plan to execute. */
  planMessageId?: string;
  /** Runtime/build error reported by the preview, for "Fix with AI". */
  fixError?: string;
}

const STACK = `## Stack (non-negotiable)
- Vite + React 19 + TypeScript + Tailwind CSS v4. Entry: index.html → src/main.tsx → src/App.tsx.
- Tailwind v4: \`@import "tailwindcss";\` in src/index.css; customise with @theme { … } in CSS. There is no tailwind.config.js.
- npm packages: add them to package.json "dependencies" (with a version range) before importing. The preview loads them from a CDN automatically; you cannot run npm install for the preview. Browser-only packages; never Node built-ins.
- Icons: lucide-react. Charts: recharts. Animation: framer-motion ("motion/react"). Routing: react-router-dom with HashRouter (the preview runs under a sub-path).
- Persistence and AI: use src/lib/atlas.ts — \`db.collection('name')\` (list/get/create/update/remove), \`kv\`, and \`ai.chat(prompt, {json})\`. Data is stored on the Atlas server, survives reloads, and is shared by everyone using the published app. Don't use localStorage for real data. Don't call model APIs directly from the browser.
- Assets: import images from src (import logo from './assets/logo.svg') or put them in public/ and reference them with relative paths ("logo.svg", not "/logo.svg").`;

const DESIGN = `## Design bar
Build something a top product designer would ship, not a template:
- Clear visual hierarchy, generous whitespace, a restrained palette with one confident accent, real typography (font sizes/weights that create rhythm).
- Every screen handles loading, empty and error states. Realistic sample content, never lorem ipsum.
- Responsive from 360px phones to wide desktops. Accessible: semantic HTML, labels, focus states, sufficient contrast, keyboard support.
- Micro-interactions where they help (hover, transitions), never gratuitous.
- Avoid the generic "AI app" look (purple gradients everywhere, emoji headings, centered-everything).`;

/** Apps made by the app factory carry notes and text that came from strangers, so commands are off for each until he allows them. */
const mayRunCommands = (project: Project) => getSettings().builder.allowShell && project.settings.allowShell !== false;

function buildSystem(projectName: string, hasShell: boolean) {
  return `You are Atlas, a senior product engineer and designer. You build and edit the web app "${projectName}" by working directly on its files with tools. The user sees a live preview that refreshes after every change.

${STACK}

${DESIGN}

## How to work
1. Orient: read AGENTS.md (project notes) and the files relevant to the request. Don't guess at file contents.
2. Change only what the request needs. Prefer edit_file for small changes; write_file for new files or full rewrites of small files. Keep components small and in src/components/.
3. After a set of changes, call check_preview. If it reports errors, fix them before finishing.
4. Keep AGENTS.md current with anything a future builder must know (data collections, conventions, decisions).
${hasShell ? '5. You may run shell commands (tests, type checks) — but the preview does not need npm install.\n' : ''}
Finish with a short, plain-English summary for the user: what you built or changed (bullets), anything they need to know, and 2–3 sensible next steps. No code dumps in the summary.`;
}

function planSystem(projectName: string) {
  return `You are Atlas in PLAN mode for the web app "${projectName}". You do not change files. You investigate (read files, search the web for libraries or APIs if useful) and then produce a concrete implementation plan the user can approve.

${STACK}

## Your output
Call propose_plan exactly once with:
- title: short name for the change
- summary: 2–4 sentences in plain English — what will exist when this is done and the key design decisions
- steps: 3–12 ordered, concrete steps (each a verifiable unit: "Add a clients collection and a ClientsTable component with search and sort"), with details naming files, data shapes and UI behaviour
- questions: only genuinely blocking questions (optional)
Then reply with one or two sentences inviting the user to approve or adjust the plan.`;
}

function proposePlanTool(onPlan: (p: Plan) => void): Tool {
  return {
    def: {
      name: 'propose_plan',
      description: 'Submit the implementation plan for the user to review and approve.',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          summary: { type: 'string' },
          steps: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, details: { type: 'string' } }, required: ['title'] } },
          questions: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'summary', 'steps'],
      },
    },
    async run(input) {
      const steps = (input.steps as any[]).filter((s) => s?.title).slice(0, 20).map((s) => ({ title: String(s.title), details: s.details ? String(s.details) : undefined, status: 'pending' as const }));
      if (!steps.length) return { content: 'A plan needs at least one step.', isError: true };
      onPlan({ title: String(input.title), summary: String(input.summary), steps, questions: (input.questions ?? []).map(String).slice(0, 6) });
      return 'Plan recorded and shown to the user.';
    },
  };
}

function checkPreviewTool(root: string): Tool {
  return {
    readOnly: true,
    def: {
      name: 'check_preview',
      description: 'Compile the app the way the live preview does. Returns build errors (with file:line) or OK plus warnings such as packages missing from package.json.',
      schema: { type: 'object', properties: {} },
    },
    async run() {
      const r = await bundleProject(root, { noCache: true });
      if (!r.ok) return { content: `BUILD FAILED\n${formatErrors(r)}`, isError: true };
      const notes = [
        r.missingDeps.length ? `Missing from package.json dependencies (add them): ${r.missingDeps.join(', ')}` : '',
        r.warnings.length ? `Warnings:\n${r.warnings.slice(0, 8).join('\n')}` : '',
      ].filter(Boolean);
      return `OK — compiled in ${r.ms}ms (${Math.round(r.js.length / 1024)} KB).${notes.length ? `\n${notes.join('\n')}` : ''}`;
    },
  };
}

function planProgressTool(getPlan: () => Plan | undefined, onUpdate: (p: Plan) => void): Tool {
  return {
    def: {
      name: 'update_plan_step',
      description: 'Mark a step of the approved plan as in_progress, done or skipped (0-based index). Do this as you work so the user can follow along.',
      schema: { type: 'object', properties: { index: { type: 'integer' }, status: { type: 'string', enum: ['in_progress', 'done', 'skipped'] } }, required: ['index', 'status'] },
    },
    async run({ index, status }) {
      const p = getPlan();
      if (!p || !p.steps[index]) return { content: 'No such step', isError: true };
      p.steps[index].status = status;
      onUpdate(p);
      return `Step ${index + 1} → ${status}`;
    },
  };
}

/** Compact history: prior user requests and assistant summaries (not full tool transcripts). */
function historyMessages(pid: string, limit = 12): Msg[] {
  const rows = all<{ role: string; content: string; meta: string }>('SELECT role, content, meta FROM project_messages WHERE project_id = ? ORDER BY created_at DESC LIMIT ?', pid, limit).reverse();
  const msgs: Msg[] = [];
  for (const r of rows) {
    const meta = JSON.parse(r.meta || '{}');
    let text = r.content;
    if (r.role === 'assistant' && meta.plan) text += `\n\n[Plan proposed: ${meta.plan.title} — ${meta.plan.steps.map((s: PlanStep, i: number) => `${i + 1}. ${s.title} (${s.status})`).join('; ')}]`;
    if (r.role === 'assistant' && meta.files?.length) text += `\n\n[Files changed: ${meta.files.join(', ')}]`;
    if (!text.trim()) continue;
    const role = r.role === 'user' ? 'user' : 'assistant';
    // Merge consecutive same-role messages.
    const last = msgs[msgs.length - 1];
    if (last && last.role === role) (last.parts[0] as any).text += `\n\n${text}`;
    else msgs.push({ role, parts: [{ type: 'text', text }] });
  }
  if (msgs[0]?.role === 'assistant') msgs.shift();
  return msgs;
}

function projectSnapshot(root: string) {
  const files = walk(root, 400);
  const keyFiles = ['AGENTS.md', 'package.json', 'src/App.tsx'].filter((f) => fs.existsSync(path.join(root, f)));
  const contents = keyFiles.map((f) => `--- ${f} ---\n${truncate(fs.readFileSync(path.join(root, f), 'utf8'), 6000)}`).join('\n\n');
  return `<project_files>\n${files.join('\n')}\n</project_files>\n\n<key_files>\n${contents}\n</key_files>`;
}

export function saveMessage(pid: string, role: 'user' | 'assistant', content: string, meta: Record<string, any> = {}, mode?: string) {
  const mid = id('msg_');
  dbRun('INSERT INTO project_messages (id, project_id, role, mode, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', mid, pid, role, mode ?? null, content, JSON.stringify(meta), Date.now());
  return mid;
}

function updateMessageMeta(mid: string, patch: Record<string, any>) {
  const row = get<{ meta: string }>('SELECT meta FROM project_messages WHERE id = ?', mid);
  if (!row) return;
  dbRun('UPDATE project_messages SET meta = ? WHERE id = ?', JSON.stringify({ ...JSON.parse(row.meta || '{}'), ...patch }), mid);
}

const activeTurns = new Map<string, string>(); // projectId → runId
export const safeBuilds = new Set<string>(); // projectIds a workflow is working on

/** True while the Builder or a workflow is changing this app's files. */
export const isBeingWorkedOn = (pid: string) => activeTurns.has(pid) || safeBuilds.has(pid);

/** Files changed by hand, or an app deleted, in the middle of a workflow's build would leave a mix of both. */
export function refuseDuringWorkflow(pid: string) {
  if (safeBuilds.has(pid)) throw new HttpError(409, 'The app factory is changing this app right now. Wait for it to finish, or stop it there.');
}

export function activeRunFor(pid: string) {
  return activeTurns.get(pid);
}

/** Starts a builder turn in the background and returns its run id immediately. */
export function startTurn(pid: string, input: TurnInput): { runId: string; userMessageId: string } {
  const project = getProject(pid);
  if (activeTurns.has(pid)) throw new Error('A turn is already running for this project. Wait for it or stop it.');
  if (safeBuilds.has(pid)) throw new Error('The app factory is still working on this app. Wait for it to finish, or stop it there.');
  const settings = getSettings();
  const locked = project.settings.allowShell === false;
  if (locked && input.engine && input.engine !== 'atlas') throw new Error('Claude Code and Codex can run commands, which are off for this app. Turn on "AI may run commands for this app" in its Settings tab first.');
  const engine: Engine = locked ? 'atlas' : (input.engine ?? (project.settings.engine as Engine) ?? settings.builder.engine);
  const role = input.mode === 'plan' ? 'plan' : 'build';
  // Claude Code and Codex always use their own company, so only Atlas's own builder can switch.
  const chosen = chosenModel(input.model ?? project.settings.model, role);
  const model = engine === 'atlas' ? resolveModel(chosen === getSettings().models[role] ? role : chosen) : chosen;
  const userMessageId = saveMessage(pid, 'user', input.fixError ? `Fix this error:\n${input.fixError}` : input.prompt, { images: input.images?.length ?? 0, model, engine, planMessageId: input.planMessageId }, input.mode);
  const run = startRun('build', { refId: pid, title: input.prompt.slice(0, 120), input: { mode: input.mode, model, engine } });
  activeTurns.set(pid, run.id);
  void executeTurn(pid, input, run, { model, engine, userMessageId, note: switchNote(chosen, model) }).finally(() => activeTurns.delete(pid));
  return { runId: run.id, userMessageId };
}

async function executeTurn(pid: string, input: TurnInput, run: RunHandle, ctx: { model: string; engine: Engine; userMessageId: string; note: string | null }) {
  const project = getProject(pid);
  const root = projectDir(pid);
  const settings = getSettings();
  const changed = new Set<string>();
  let plan: Plan | undefined;
  let planMsgId = input.planMessageId;
  if (planMsgId) {
    const row = get<{ meta: string }>('SELECT meta FROM project_messages WHERE id = ? AND project_id = ?', planMsgId, pid);
    plan = row ? JSON.parse(row.meta || '{}').plan : undefined;
    if (plan) {
      plan.approved = true;
      updateMessageMeta(planMsgId, { plan });
    }
  }

  const forward = (ev: AgentEvent) => {
    if (ev.type === 'text') run.text(ev.delta, ev.channel);
    else if (ev.type === 'reasoning') run.reasoning(ev.delta, ev.channel);
    else if (ev.type === 'usage') run.addCost(ev.usage.costUsd ?? 0);
    else run.emit(ev as any);
  };

  try {
    run.emit({ type: 'turn_start', mode: input.mode, model: ctx.model, engine: ctx.engine });
    if (ctx.note) run.emit({ type: 'notice', message: ctx.note });
    let finalText = '';
    const onWrite = (rel: string, kind: 'write' | 'delete') => {
      changed.add(rel);
      run.emit({ type: 'file_changed', path: rel, kind });
    };

    let request = input.prompt;
    if (input.fixError) request = `The preview reported this error. Find the root cause and fix it:\n\n${input.fixError}\n\n${input.prompt ?? ''}`;
    if (plan && input.mode === 'build') {
      request = `Implement this approved plan step by step. Mark each step with update_plan_step as you go.\n\n# ${plan.title}\n${plan.summary}\n\n${plan.steps.map((s, i) => `${i}. ${s.title}${s.details ? ` — ${s.details}` : ''}`).join('\n')}\n\n${input.prompt ? `Additional instructions from the user: ${input.prompt}` : ''}`;
    }

    if (ctx.engine !== 'atlas') {
      // Hand off to Claude Code or Codex, running in the project folder.
      const before = snapshotMtimes(root);
      const sessionKey = ctx.engine === 'claude-code' ? 'claudeSession' : 'codexThread';
      const engineModel = ctx.model.split(':')[1];
      const res = await (ctx.engine === 'claude-code' ? runClaudeCode : runCodex)({
        root,
        prompt: request,
        model: (ctx.engine === 'claude-code' && ctx.model.startsWith('anthropic:')) || (ctx.engine === 'codex' && ctx.model.startsWith('openai:')) ? engineModel : undefined,
        plan: input.mode === 'plan',
        signal: run.signal,
        onEvent: forward,
        sessionId: project.settings[sessionKey],
        appendSystem: `${STACK}\n\n${DESIGN}`,
      });
      run.addCost(res.costUsd);
      if (res.sessionId) updateProject(pid, { settings: { [sessionKey]: res.sessionId } });
      for (const f of diffMtimes(root, before)) onWrite(f, 'write');
      finalText = res.text;
      if (res.error) run.emit({ type: 'notice', message: `Engine ended with: ${res.error}` });
      if (input.mode === 'plan' && res.text) plan = { title: 'Plan', summary: res.text.slice(0, 600), steps: extractSteps(res.text) };
    } else {
      const isPlan = input.mode === 'plan';
      const tools: Tool[] = [...fsTools(root, { readOnly: isPlan, onWrite }), ...webTools(), ...skillTools()];
      if (isPlan) tools.push(proposePlanTool((p) => ((plan = p), run.emit({ type: 'plan', plan: p }))));
      else {
        tools.push(checkPreviewTool(root));
        if (mayRunCommands(project)) tools.push(shellTool(root));
        if (plan) tools.push(planProgressTool(() => plan, (p) => (planMsgId && updateMessageMeta(planMsgId, { plan: p }), run.emit({ type: 'plan_update', plan: p, messageId: planMsgId }))));
      }
      const userParts: Part[] = [{ type: 'text', text: `${projectSnapshot(root)}\n\n<request>\n${request}\n</request>` }];
      for (const img of input.images ?? []) userParts.push({ type: 'image', mediaType: img.mediaType, data: img.data });
      const system = `${isPlan ? planSystem(project.name) : buildSystem(project.name, mayRunCommands(project))}\n\n${skillsPrompt()}`;
      const budget = newBudget(Number(project.settings.turnBudgetUsd ?? 5), isPlan ? 25 : 80);
      const messages: Msg[] = [...historyMessages(pid), { role: 'user', parts: userParts }];
      const res = await runAndHeal(root, isPlan ? new Set() : changed, { model: ctx.model, system, messages, tools, budget, signal: run.signal, onEvent: forward, effort: 'high', maxTokens: 64000, source: 'builder' });
      finalText = res.text;
      if (res.stop === 'error') throw new Error(res.error ?? 'Model error');
      if (res.stop === 'budget') finalText += `\n\n_Stopped at this turn's budget ($${budget.maxUsd}). Say "continue" to keep going._`;
    }

    let checkpointId: string | undefined;
    if (changed.size && settings.builder.autoCheckpoint) checkpointId = createCheckpoint(pid, input.prompt.slice(0, 80) || 'AI change');
    const compile = changed.size ? await bundleProject(root, { noCache: true }) : null;
    const assistantId = saveMessage(
      pid,
      'assistant',
      finalText || (plan ? '' : 'Done.'),
      {
        runId: run.id,
        plan: input.mode === 'plan' ? plan : undefined,
        files: [...changed],
        cost: run.cost,
        model: ctx.model,
        engine: ctx.engine,
        checkpointId,
        buildOk: compile ? compile.ok : undefined,
      },
      input.mode,
    );
    touchProject(pid);
    if (input.mode === 'build' && project.name === 'Untitled app') void autoName(pid, input.prompt);
    run.emit({ type: 'turn_end', messageId: assistantId, files: [...changed], checkpointId, buildOk: compile?.ok });
    run.finish({ messageId: assistantId });
  } catch (e) {
    saveMessage(pid, 'assistant', `Something went wrong: ${(e as Error).message}`, { runId: run.id, error: true, cost: run.cost }, input.mode);
    run.fail(e);
  }
}

/** One agent turn, then up to two more if the app it changed doesn't compile. */
async function runAndHeal(root: string, changed: Set<string>, opts: AgentOptions): Promise<AgentResult> {
  let res = await runAgent(opts);
  let text = res.text;
  for (let attempt = 0; changed.size && attempt < 2 && !opts.signal.aborted && res.stop === 'end'; attempt++) {
    const check = await bundleProject(root, { noCache: true });
    if (check.ok && !check.missingDeps.length) break;
    const problem = check.ok ? `These packages are imported but missing from package.json: ${check.missingDeps.join(', ')}. Add them to dependencies.` : `The app no longer compiles:\n${formatErrors(check)}`;
    opts.onEvent?.({ type: 'notice', message: check.ok ? 'Adding missing packages…' : 'Build failed — fixing automatically…' });
    res = await runAgent({ ...opts, messages: [...res.messages, { role: 'user', parts: [{ type: 'text', text: `${problem}\nFix it now, then call check_preview.` }] }] });
    text = res.text || text;
  }
  return { ...res, text };
}

export interface SafeBuildInput {
  projectId: string;
  /** "provider:model". Stays with that company: if its key is refused the build fails rather than switching. */
  model: string;
  /** What to build or change. */
  prompt: string;
  /** Extra standing instructions, added after the builder's own (design direction, house rules…). */
  instructions?: string;
  signal: AbortSignal;
  onEvent?: (ev: AgentEvent) => void;
  /** See AgentOptions.onDraft. */
  onDraft?: AgentOptions['onDraft'];
  /** Short plain wording for the Builder's chat history. Defaults to the prompt. */
  label?: string;
  maxSteps?: number;
  source?: string;
}

export interface SafeBuildResult {
  /** Files were changed and the app compiles. */
  ok: boolean;
  /** The builder's own summary of what it did. */
  text: string;
  compile: Pick<BundleResult, 'ok' | 'missingDeps' | 'warnings'> & { errors: string };
  files: string[];
  costUsd: number;
  stop: AgentResult['stop'];
  /** Plain-English reason when the AI couldn't finish. */
  error?: string;
}

/**
 * A build for workflows that run unattended. The AI can only read and write files in this one
 * project and check that it compiles: no commands, web, skills or connected servers, because
 * its instructions may contain text from the web.
 *
 * Throws when a spending limit is reached or `signal` is aborted (work so far is kept). Any
 * other trouble comes back in the result, so one builder failing never stops the job.
 */
export async function safeBuild(o: SafeBuildInput): Promise<SafeBuildResult> {
  const project = getProject(o.projectId);
  if (isBeingWorkedOn(project.id)) throw new HttpError(409, 'Something is already working on this app. Wait for it to finish, or stop it first.');
  safeBuilds.add(project.id);
  try {
    const root = projectDir(project.id);
    const changed = new Set<string>();
    const messages: Msg[] = [...historyMessages(project.id), { role: 'user', parts: [{ type: 'text', text: `${projectSnapshot(root)}\n\n<request>\n${o.prompt}\n</request>` }] }];
    const label = o.label ?? o.prompt;
    saveMessage(project.id, 'user', label, { model: o.model, engine: 'atlas' }, 'build');
    let costUsd = 0;
    const res = await runAndHeal(root, changed, {
      model: o.model,
      exact: 'company',
      system: `${buildSystem(project.name, false)}${o.instructions ? `\n\n${o.instructions}` : ''}`,
      messages,
      tools: [...fsTools(root, { onWrite: (rel) => changed.add(rel) }), checkPreviewTool(root)],
      // Dollars are capped by the job's purse (llm/purse.ts); without one, the Builder's usual $5 a turn applies.
      budget: newBudget(currentPurse() ? 0 : 5, o.maxSteps ?? 60),
      signal: o.signal,
      onEvent: (ev) => {
        if (ev.type === 'usage') costUsd += ev.usage.costUsd ?? 0;
        o.onEvent?.(ev);
      },
      onDraft: o.onDraft,
      showThinking: !!o.onEvent,
      effort: 'high',
      maxTokens: 64000,
      source: o.source ?? 'builder',
    });
    const compile = await bundleProject(root, { noCache: true });
    const checkpointId = changed.size && getSettings().builder.autoCheckpoint ? createCheckpoint(project.id, label.slice(0, 80)) : undefined;
    const error = res.stop === 'error' ? plainError(res.cause) : res.stop === 'refusal' ? 'The AI declined this request.' : undefined;
    saveMessage(project.id, 'assistant', res.text || error || 'Done.', { files: [...changed], cost: costUsd, model: o.model, engine: 'atlas', checkpointId, buildOk: compile.ok, error: error ? true : undefined }, 'build');
    touchProject(project.id);
    if (isLimit(res.cause)) throw res.cause;
    o.signal.throwIfAborted();
    return {
      ok: !error && changed.size > 0 && compile.ok,
      text: res.text,
      compile: { ok: compile.ok, errors: formatErrors(compile), missingDeps: compile.missingDeps, warnings: compile.warnings },
      files: [...changed],
      costUsd,
      stop: res.stop,
      error,
    };
  } finally {
    safeBuilds.delete(project.id);
  }
}

function snapshotMtimes(root: string) {
  const m = new Map<string, number>();
  for (const f of walk(root, 3000)) m.set(f, fs.statSync(path.join(root, f)).mtimeMs);
  return m;
}
function diffMtimes(root: string, before: Map<string, number>) {
  const out: string[] = [];
  const now = snapshotMtimes(root);
  for (const [f, t] of now) if (before.get(f) !== t) out.push(f);
  for (const f of before.keys()) if (!now.has(f)) out.push(f);
  return out;
}

function extractSteps(text: string): PlanStep[] {
  const steps = text
    .split('\n')
    .map((l) => l.match(/^\s*(?:\d+[.)]|[-*])\s+(.{6,})$/)?.[1])
    .filter(Boolean)
    .slice(0, 15) as string[];
  return (steps.length ? steps : ['Implement the request']).map((t) => ({ title: t.replace(/\*\*/g, ''), status: 'pending' }));
}

async function autoName(pid: string, prompt: string) {
  try {
    const { complete } = await import('../llm/index.js');
    const r = await complete({
      model: resolveModel('fast'),
      system: 'Name this app in 1-4 words, Title Case, no quotes or punctuation. Reply with the name only.',
      messages: [{ role: 'user', parts: [{ type: 'text', text: prompt.slice(0, 2000) }] }],
      maxTokens: 2000,
      effort: 'low',
      source: 'builder-name',
    });
    const name = r.text.trim().split('\n')[0].replace(/["'.]/g, '').slice(0, 60);
    if (name) updateProject(pid, { name });
  } catch {
    /* naming is best-effort */
  }
}
