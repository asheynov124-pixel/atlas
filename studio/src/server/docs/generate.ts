import { stream, resolveModel, type Msg } from '../llm/index.js';
import type { RunHandle } from '../hub.js';
import { extractJson } from '../util.js';
import { normalize, type DocContent, type DocType, type MemoContent, type WhiteboardContent } from './model.js';
import { getDoc, saveDoc } from './store.js';
import { checkFormula } from './formula.js';

/**
 * AI generation and AI editing for every document type. Memos stream markdown straight into
 * the editor; structured types (slides, sheets, whiteboards) ask for JSON and are normalized
 * before saving; animations ask for one self-contained HTML document.
 */

const TODAY = () => new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

const MEMO_SYSTEM = () => `You write documents for a busy professional. Today is ${TODAY()}.

Write in plain English: short sentences, active voice, concrete nouns, no filler, no throat-clearing. Lead with the bottom line — the first paragraph after the title states the answer or recommendation. Use headings so a reader can skim. Use bullet lists for parallel items and tables for comparisons. A touch of wit or a vivid image is welcome when it sharpens a point; never at the expense of precision.

Output format — exactly this, nothing before or after:
---
style: modern | legal
to: <recipient, legal style only>
from: <author, legal style only>
date: <date, legal style only>
re: <subject line, legal style only>
---
# <Title>
<markdown body>

Use style "legal" for legal memoranda, briefs, client letters about legal matters, or anything addressed to a court, client or partner at a law firm. Legal memos use these sections where they fit: Question Presented, Brief Answer, Statement of Facts, Discussion (with sub-headings per issue), Conclusion.

Never invent case names, citations, statutes, quotations or facts. If an authority is needed and you are not certain it exists exactly as cited, write [citation needed] and describe what authority would support the point. Leave placeholders like [Client name] for facts you don't have.`;

const SLIDES_SYSTEM = `You are a presentation designer who writes like a great speechwriter. Build a deck that a person could present tomorrow.

Rules:
- One idea per slide. Slide titles are full-sentence takeaways ("Spend fell 18% after we moved discovery in-house"), not topic labels ("Spend").
- At most 6 bullets per slide, at most 12 words per bullet. No paragraphs on slides — put the detail in "notes" (speaker notes, 2–5 sentences, conversational).
- When the content has numbers, show them with a chart slide (bar for comparisons, line for trends, pie only for parts of a whole with ≤6 slices). Use realistic, internally consistent numbers; if the user gave none, label the chart title "Illustrative".
- Open with a "title" slide, use "section" slides to break long decks into parts, and close with a clear ask or summary slide.
- Use "two-column" for comparisons (before/after, pros/cons, us/them) and "quote" for a single memorable line.
- Pick the theme that fits: midnight (tech, bold), paper (editorial, warm), ocean (calm, data), ember (energetic), forest (sustainability, health), mono (minimal), legal (law firm, courtroom, formal).
- Default to 8–12 slides unless asked otherwise.

Return JSON only:
{"title": string, "theme": "midnight"|"paper"|"ocean"|"ember"|"forest"|"mono"|"legal",
 "slides": [{"layout": "title"|"bullets"|"two-column"|"quote"|"chart"|"section",
   "title": string, "subtitle"?: string, "bullets"?: string[],
   "leftTitle"?: string, "left"?: string[], "rightTitle"?: string, "right"?: string[],
   "quote"?: string, "attribution"?: string,
   "chart"?: {"type": "bar"|"line"|"pie", "labels": string[], "series": [{"name": string, "values": number[]}]},
   "notes"?: string}]}`;

const SHEET_SYSTEM = `You build spreadsheets that an accountant would trust.

Rules:
- Every total, subtotal, ratio and derived number is a FORMULA ("=SUM(B2:B9)"), never a typed-in result.
- Put inputs/assumptions in a clearly labelled block (bold header "Assumptions") and reference them by cell, so changing one input updates everything.
- Row 1 holds bold column headers. Put a short title above only if it helps; keep the table rectangular.
- Formats: "currency" for money, "percent" for rates (store 0.07, not 7), "integer" for counts, "number" for decimals, "date" for dates (enter dates as =DATE(2026,1,15)).
- Use several sheets when the problem has separate parts (e.g. "Inputs", "Model", "Summary"); cross-sheet refs look like Inputs!B3 or 'Cash Flow'!C10.
- Supported functions: SUM AVERAGE MIN MAX COUNT COUNTA IF IFS AND OR NOT ROUND ROUNDUP ROUNDDOWN ABS SUMIF SUMIFS COUNTIF COUNTIFS AVERAGEIF VLOOKUP XLOOKUP INDEX MATCH CONCAT TEXT LEN UPPER LOWER TRIM LEFT RIGHT MID TODAY NOW DATE YEAR MONTH DAY EDATE DAYS IFERROR PMT FV PV NPV SUMPRODUCT MEDIAN. Use nothing else.
- Keep it under 600 cells. Set colWidths in pixels for wide text columns (e.g. {"A": 220}).

Return JSON only:
{"title": string, "sheets": [{"name": string, "colWidths"?: {"A": number},
  "cells": {"A1": {"v": "Item", "bold": true}, "B2": {"v": 1200, "fmt": "currency"}, "B10": {"v": "=SUM(B2:B9)", "fmt": "currency", "bold": true}}}]}`;

const WHITEBOARD_SYSTEM = `You draw clear diagrams on an Excalidraw whiteboard: flowcharts, process maps, mind maps, architecture diagrams, timelines (including litigation timelines and case chronologies), org charts, decision trees, and comparison boards.

Output a list of element "skeletons". Coordinates are pixels; x grows right, y grows down. Layout rules:
- Lay out on a grid. Boxes are 180–260 wide and 70–100 tall; leave 60–90px gaps. Never overlap boxes.
- Flowcharts run top-to-bottom; timelines run left-to-right along a horizontal line with dated boxes above/below alternately; mind maps radiate from a central ellipse.
- Shapes: "rectangle" for steps/things, "diamond" for decisions (wider: 220×120), "ellipse" for start/end or central topics, "text" for headings/annotations, "frame" to group a region (with "children" ids).
- Give every shape an "id" and a short "label": {"text": "…"} (≤ 6 words per line; use \\n for line breaks).
- Connect with "arrow" elements: {"type":"arrow","x":<start x>,"y":<start y>,"start":{"id":"a"},"end":{"id":"b"},"label"?:{"text":"yes"}} — x/y can be the source box's edge; bindings snap them.
- Colour with intent using backgroundColor + "fillStyle":"solid": #a5d8ff (blue, normal), #b2f2bb (green, start/success), #ffec99 (yellow, decisions/notes), #ffc9c9 (red, risks/deadlines), #d0bfff (purple, people), #e9ecef (grey, background info). strokeColor "#1e1e1e".
- Add one "text" title at the top (fontSize 28).

Return JSON only: {"title": string, "background": "#ffffff", "elements": [ ...skeletons ]}`;

const ANIMATION_SYSTEM = `You are a motion designer who codes. Produce ONE self-contained HTML document that plays an animation.

Rules:
- Prefer a single full-viewport <canvas> drawn with requestAnimationFrame — that makes it recordable to video. Use SVG/CSS only when the user wants typography-heavy or diagram-style motion.
- It must fill the viewport (100vw × 100vh), scale crisply with devicePixelRatio, start automatically, and loop seamlessly unless told otherwise.
- Make it beautiful: considered palette, easing (never linear motion for UI elements), timing that breathes. Typography: system-ui or Inter.
- No external assets except, if truly needed, GSAP from https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js. No images, no fonts from elsewhere.
- Set window.__ATLAS_DURATION = <loop length in seconds> in a script.
- No alert/prompt, no network calls, no localStorage.

Return ONLY the HTML document inside a single \`\`\`html code fence.`;

const SYSTEM: Record<DocType, () => string> = {
  memo: MEMO_SYSTEM,
  slides: () => SLIDES_SYSTEM,
  sheet: () => SHEET_SYSTEM,
  whiteboard: () => WHITEBOARD_SYSTEM,
  animation: () => ANIMATION_SYSTEM,
};

const LABEL: Record<DocType, string> = { memo: 'document', slides: 'deck', sheet: 'spreadsheet', whiteboard: 'whiteboard', animation: 'animation' };

/** Parse the memo format (front matter + markdown). */
export function parseMemoOutput(text: string): { content: MemoContent; title?: string } {
  let body = text.trim().replace(/^```(?:markdown|md)?\s*/i, '').replace(/```\s*$/, '');
  const meta: Record<string, string> = {};
  const fm = body.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  if (fm) {
    for (const line of fm[1].split('\n')) {
      const m = line.match(/^\s*([a-zA-Z]+)\s*:\s*(.*)$/);
      if (m) meta[m[1].toLowerCase()] = m[2].trim();
    }
    body = body.slice(fm[0].length);
  }
  const title = body.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const style = /legal/i.test(meta.style ?? '') ? 'legal' : 'modern';
  const header = style === 'legal' ? { to: meta.to ?? '', from: meta.from ?? '', date: meta.date || TODAY(), re: meta.re ?? title ?? '', cc: meta.cc || undefined } : undefined;
  return { content: { markdown: body.trim() + '\n', style, ...(header ? { header } : {}) }, title };
}

/** Compact a full Excalidraw scene to a skeleton the model can read and rewrite. */
export function sceneToSkeleton(c: WhiteboardContent): any[] {
  if (c.skeleton?.length && !c.elements.length) return c.skeleton;
  const els = c.elements.filter((e: any) => !e.isDeleted);
  const byId = new Map(els.map((e: any) => [e.id, e]));
  const out: any[] = [];
  for (const e of els) {
    if (e.type === 'text' && e.containerId && byId.has(e.containerId)) continue;
    const r = (n: number) => Math.round(n);
    const base: any = { type: e.type, id: e.id, x: r(e.x), y: r(e.y) };
    if (['rectangle', 'ellipse', 'diamond', 'frame'].includes(e.type)) {
      base.width = r(e.width);
      base.height = r(e.height);
      const label = els.find((t: any) => t.type === 'text' && t.containerId === e.id);
      if (label) base.label = { text: label.text };
      if (e.backgroundColor && e.backgroundColor !== 'transparent') {
        base.backgroundColor = e.backgroundColor;
        base.fillStyle = e.fillStyle;
      }
      if (e.type === 'frame') {
        base.name = e.name;
        base.children = els.filter((x: any) => x.frameId === e.id).map((x: any) => x.id);
      }
    } else if (e.type === 'text') {
      base.text = e.text;
      base.fontSize = e.fontSize;
    } else if (e.type === 'arrow' || e.type === 'line') {
      base.width = r(e.width);
      base.height = r(e.height);
      if (e.startBinding?.elementId) base.start = { id: e.startBinding.elementId };
      if (e.endBinding?.elementId) base.end = { id: e.endBinding.elementId };
      const label = els.find((t: any) => t.type === 'text' && t.containerId === e.id);
      if (label) base.label = { text: label.text };
    } else continue;
    out.push(base);
  }
  return out;
}

function contentForPrompt(type: DocType, content: DocContent): string {
  switch (type) {
    case 'memo': {
      const m = content as MemoContent;
      const fm = m.style === 'legal' ? `---\nstyle: legal\nto: ${m.header?.to ?? ''}\nfrom: ${m.header?.from ?? ''}\ndate: ${m.header?.date ?? ''}\nre: ${m.header?.re ?? ''}\n---\n` : '---\nstyle: modern\n---\n';
      return fm + m.markdown;
    }
    case 'whiteboard':
      return JSON.stringify({ elements: sceneToSkeleton(content as WhiteboardContent) });
    case 'animation':
      return '```html\n' + (content as any).html + '\n```';
    default:
      return JSON.stringify(content);
  }
}

interface ModelCallResult {
  text: string;
  cost: number;
}

async function callModel(run: RunHandle, opts: { model?: string; system: string; messages: Msg[]; streamText: boolean; json: boolean; label: string }): Promise<ModelCallResult> {
  let text = '';
  let cost = 0;
  let lastReport = 0;
  for await (const ev of stream({
    model: resolveModel(opts.model ?? 'docs', 'docs'),
    system: opts.system,
    messages: opts.messages,
    json: opts.json,
    maxTokens: 64000,
    effort: 'medium',
    signal: run.signal,
    source: 'docs',
  })) {
    if (ev.type === 'reasoning') run.reasoning(ev.delta);
    else if (ev.type === 'text') {
      text += ev.delta;
      if (opts.streamText) run.text(ev.delta);
      else if (text.length - lastReport > 1500) {
        lastReport = text.length;
        run.emit({ type: 'progress', chars: text.length, label: opts.label });
      }
    } else if (ev.type === 'done') {
      cost = ev.usage.costUsd ?? 0;
      run.addCost(cost);
      if (ev.stop === 'refusal') throw new Error(ev.refusal ?? 'The model declined this request.');
      if (ev.stop === 'max_tokens') run.emit({ type: 'notice', message: 'The reply hit the length limit; the document may be incomplete.' });
    }
  }
  return { text, cost };
}

function parseOutput(type: DocType, text: string): { content: DocContent; title?: string } {
  switch (type) {
    case 'memo':
      return parseMemoOutput(text);
    case 'animation': {
      const html = text.match(/```html\s*([\s\S]*?)```/i)?.[1] ?? text;
      const dur = Number(html.match(/__ATLAS_DURATION\s*=\s*([\d.]+)/)?.[1]);
      const title = html.match(/<title>([^<]{1,120})<\/title>/i)?.[1];
      return { content: normalize('animation', { html, duration: dur || 8 }), title };
    }
    case 'whiteboard': {
      const j = extractJson(text);
      return { content: normalize('whiteboard', { skeleton: j.elements ?? j.skeleton ?? j, appState: { viewBackgroundColor: j.background } }), title: j.title };
    }
    default: {
      const j = extractJson(text);
      return { content: normalize(type, j), title: typeof j?.title === 'string' ? j.title : undefined };
    }
  }
}

function summarize(type: DocType, c: DocContent): string {
  switch (type) {
    case 'slides':
      return `${(c as any).slides.length} slides`;
    case 'sheet': {
      const sh = (c as any).sheets;
      const cells = sh.reduce((n: number, s: any) => n + Object.keys(s.cells).length, 0);
      const bad = sh.flatMap((s: any) => Object.values<any>(s.cells).filter((x) => typeof x.v === 'string' && x.v.startsWith('=') && checkFormula(x.v))).length;
      return `${sh.length} sheet${sh.length > 1 ? 's' : ''}, ${cells} cells${bad ? ` (${bad} formula${bad > 1 ? 's' : ''} need fixing)` : ''}`;
    }
    case 'whiteboard':
      return `${(c as any).skeleton?.length ?? (c as any).elements.length} elements`;
    case 'animation':
      return `${Math.round((c as any).html.length / 1024)} KB of HTML`;
    default:
      return `${(c as any).markdown.split(/\s+/).length} words`;
  }
}

/** Generate a new document's content from a prompt and save it. */
export async function generateDoc(run: RunHandle, docId: string, type: DocType, prompt: string, model?: string) {
  try {
    run.emit({ type: 'status', message: `Writing your ${LABEL[type]}…` });
    const r = await callModel(run, {
      model,
      system: SYSTEM[type](),
      messages: [{ role: 'user', parts: [{ type: 'text', text: prompt }] }],
      streamText: type === 'memo',
      json: type !== 'memo' && type !== 'animation',
      label: LABEL[type],
    });
    let parsed: { content: DocContent; title?: string };
    try {
      parsed = parseOutput(type, r.text);
    } catch {
      // One corrective retry for malformed JSON.
      run.emit({ type: 'notice', message: 'The first reply was malformed — asking the model to fix it.' });
      const retry = await callModel(run, {
        model,
        system: SYSTEM[type](),
        messages: [
          { role: 'user', parts: [{ type: 'text', text: prompt }] },
          { role: 'assistant', parts: [{ type: 'text', text: r.text.slice(0, 60000) }] },
          { role: 'user', parts: [{ type: 'text', text: 'That was not valid. Reply again with only the required output format, complete.' }] },
        ],
        streamText: false,
        json: true,
        label: LABEL[type],
      });
      parsed = parseOutput(type, retry.text);
    }
    const doc = saveDoc(docId, { content: parsed.content, ...(parsed.title ? { title: parsed.title } : {}) });
    if (type !== 'memo') run.text(`Created **${doc.title}** — ${summarize(type, parsed.content)}.`);
    run.finish({ docId, title: doc.title });
  } catch (e) {
    run.fail(e);
  }
}

/** Rewrite an existing document following an instruction; snapshots the old version first. */
export async function editDoc(run: RunHandle, docId: string, instruction: string, model?: string, selection?: string) {
  try {
    const doc = getDoc(docId);
    const type = doc.type;
    run.emit({ type: 'status', message: `Updating your ${LABEL[type]}…` });
    const current = contentForPrompt(type, doc.content);
    const sel = selection ? `\n\nThe user is focused on this part:\n${selection.slice(0, 4000)}` : '';
    const r = await callModel(run, {
      model,
      system: `${SYSTEM[type]()}\n\nYou are EDITING an existing ${LABEL[type]}. Apply the user's instruction and keep everything else as it is (same structure, ids and wording) unless the instruction says otherwise. Return the COMPLETE updated ${LABEL[type]} in the same output format — never a diff, never a partial.`,
      messages: [{ role: 'user', parts: [{ type: 'text', text: `Current ${LABEL[type]} (title: "${doc.title}"):\n\n${current.slice(0, 300_000)}${sel}\n\nInstruction: ${instruction}` }] }],
      streamText: false,
      json: type !== 'memo' && type !== 'animation',
      label: LABEL[type],
    });
    const parsed = parseOutput(type, r.text);
    // Keep the legal header if the model dropped it.
    if (type === 'memo' && (doc.content as MemoContent).style === 'legal' && (parsed.content as MemoContent).style !== 'legal') {
      (parsed.content as MemoContent).style = 'legal';
      (parsed.content as MemoContent).header = (doc.content as MemoContent).header;
    }
    saveDoc(docId, { content: parsed.content }, `Before AI edit: ${instruction}`);
    run.text(`Done — ${summarize(type, parsed.content)}.`);
    run.finish({ docId });
  } catch (e) {
    run.fail(e);
  }
}
