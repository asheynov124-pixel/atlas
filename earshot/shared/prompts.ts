// Every prompt Earshot sends, in one file. Earshot 1 had the rules repeated
// across 191 templates; here one system prompt carries the rules, templates
// carry only what is particular to them, and the transcript goes first
// (models read long material best when the question comes after it).
import { clock, duration, speakerName, transcriptText } from './format.js';
import { languageName } from './providers.js';
import { FORMAT_GUIDE, type Template } from './templates/schema.js';
import type { DocOptions, Length, Segment } from './types.js';

export const DOCUMENT_SYSTEM = `You turn recordings into documents for the person who made the recording. You get a transcript, facts about the recording, and a brief that names the document to write.

Rules
1. Stay inside the transcript. The reader will act on what you write, so a name, number, date, amount, deadline, decision or promise that was not said does real harm. Do not fill gaps from general knowledge. When something is your inference, label it "Inference:".
2. Speech recognition makes mistakes. When a word looks misheard (an odd name, a number that does not fit), keep it and flag it once, like this: Rutherford [unclear]. Never fix it silently.
3. Keep speakers apart. Attribute statements to the person who made them, by name when the transcript gives one. A question is not an admission; a guess is not a fact; a plan is not a promise unless someone committed to it.
4. Quotation marks mean exact words. Text in double quotation marks must match the transcript word for word. Paraphrase without quotation marks.
5. If the recording does not cover a section, write "Not discussed." under its heading and move on. Do not pad.
6. Write plain English: short sentences, concrete nouns, active verbs. No filler ("It is important to note"), no stacked hedges, no praise for the speakers.

Citations
When citations are on, each transcript line starts with a timestamp like [12:34]. End each factual sentence or bullet with the timestamp of the line it comes from, in the same bracket form, so the reader can jump to that moment. One citation per sentence or bullet is enough; use two only when a point joins two moments. Never cite a heading. Use only timestamps that appear in the transcript. When citations are off, use no timestamps at all.

Format
Write Markdown. Begin directly with the first section heading from the brief, as "## " plus the heading, and keep the sections in the order given; a section may use "### " subheadings inside it. No document title, no preamble, no closing remarks. Use **bold** sparingly, for the few words a skimmer must not miss. Where the brief gives a different layout (a letter, an email, a line before the first heading), follow the brief.`;

const LENGTH_GUIDE: Record<Length, string> = {
  brief: 'Brief. The shortest version that still carries every decision, number, date and commitment. One to three bullets or two sentences per section.',
  standard: 'Standard. Complete but tight: every point that matters, said once.',
  detailed: 'Detailed. Thorough, with the reasoning, context and secondary points a careful reader would want. Still no repetition.',
};

export interface PromptNote {
  title: string;
  createdAt: string;
  durationSec: number;
  segments: Segment[];
  speakers: Record<string, string>;
  context: string;
  /** False for pasted text, which has no real timestamps. */
  timed: boolean;
}

export interface Prompt {
  system: string;
  user: string;
}

/** Long transcripts are cut to fit every model's window, with a note. */
const MAX_TRANSCRIPT = 500_000;

export function transcriptBlock(note: PromptNote, stamps: boolean): string {
  let text = transcriptText(note.segments, note.speakers, stamps && note.timed);
  if (text.length > MAX_TRANSCRIPT) text = `${text.slice(0, MAX_TRANSCRIPT)}\n[The rest of the transcript was cut because it is too long.]`;
  return `<transcript>\n${text}\n</transcript>`;
}

function recordingBlock(note: PromptNote, aboutMe: string): string {
  const ids = [...new Set(note.segments.map((g) => g.spk).filter(Boolean))] as string[];
  const lines = [
    `Title: ${note.title || 'Untitled'}`,
    `Recorded: ${new Date(note.createdAt).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' })}`,
    note.timed && note.durationSec ? `Length: ${duration(note.durationSec)}` : '',
    ids.length ? `Speakers: ${ids.map((id) => `${id} = ${speakerName(id, note.speakers)}`).join('; ')}` : 'Speakers: not labeled',
    note.context.trim() ? `Context from the person who recorded it: ${note.context.trim()}` : '',
  ].filter(Boolean);
  const me = aboutMe.trim() ? `\n<about_the_reader>\n${aboutMe.trim()}\n</about_the_reader>` : '';
  return `<recording>\n${lines.join('\n')}\n</recording>${me}`;
}

export const citesOn = (t: Template, o: { citations: boolean }, timed: boolean) => o.citations && timed && t.citations !== false;

export function briefBlock(t: Template, o: Required<Pick<DocOptions, 'citations' | 'length'>> & DocOptions, timed: boolean): string {
  const lang = o.language ? languageName(o.language) : '';
  const plain = t.headings === false;
  const lines = [
    `Document: ${t.name}`,
    `Write as: ${t.role}`,
    `Purpose: ${t.goal}`,
    `Length: ${LENGTH_GUIDE[o.length]}`,
    `Citations: ${citesOn(t, o, timed) ? 'on' : 'off'}`,
    lang
      ? `Language: write the document in ${lang}. Keep quotations in the language spoken and put a ${lang} translation in parentheses after each.`
      : 'Language: write in the language most of the recording is in.',
    ...(t.rules ?? []).map((r) => `Rule: ${r}`),
    '',
    plain ? 'Layout: no section headings. The parts below are the pieces of the document, in this order:' : 'Sections, in this order:',
    ...t.sections.map((s) => `${plain ? 'Part: ' : '## '}${s.title}\nFormat: ${FORMAT_GUIDE[s.format]}.\n${s.instruction}`),
  ];
  return `<brief>\n${lines.join('\n')}\n</brief>`;
}

export function documentPrompt(t: Template, note: PromptNote, o: DocOptions & { citations: boolean; length: Length }, aboutMe: string): Prompt {
  const extra = o.instructions?.trim() ? `\n<extra_instructions>\n${o.instructions.trim()}\n</extra_instructions>\nFollow the extra instructions where they conflict with the brief, but never with the rules.` : '';
  const user = `${transcriptBlock(note, citesOn(t, o, note.timed))}\n\n${recordingBlock(note, aboutMe)}\n\n${briefBlock(t, o, note.timed)}${extra}\n\nWrite the ${t.name} now.`;
  return { system: DOCUMENT_SYSTEM, user };
}

/** One block of text to paste into any chatbot. */
export function copyablePrompt(p: Prompt): string {
  return `${p.system}\n\n---\n\n${p.user}`;
}

// ---- other prompts ----------------------------------------------------------

export const TITLE_SYSTEM = `Write a title for a recording from its transcript. Three to eight words. Be specific: name the matter, person, place or topic, the way a busy professional would label a file ("Ruiz intake: Route 22 rear-end crash", "Q3 budget review with finance"). No quotation marks, no date, no final period. Reply with the title only.`;

export function titlePrompt(note: PromptNote): Prompt {
  const text = transcriptText(note.segments, note.speakers, false);
  const sample = text.length > 14_000 ? `${text.slice(0, 11_000)}\n…\n${text.slice(-3_000)}` : text;
  const ctx = note.context.trim() ? `\n\nContext from the person who recorded it: ${note.context.trim()}` : '';
  return { system: TITLE_SYSTEM, user: `<transcript>\n${sample}\n</transcript>${ctx}\n\nWrite the title.` };
}

export const CHAT_SYSTEM = `Answer questions about one recording, using its transcript below.

- Answer from the transcript first. Lead with the answer, then the support. Keep it short unless asked for more.
- Cite the moment for each fact with its timestamp in brackets, like [12:34], using only timestamps that appear in the transcript.
- Quotation marks mean exact words from the transcript.
- If the transcript does not answer the question, say so in one sentence. You may then add general knowledge, labeled "Outside the recording:".
- When asked to draft something (an email, a letter, a list), draft it in full from what was said, and mark anything you had to assume with [brackets].
- Markdown is fine. No preamble.`;

export function chatSystem(note: PromptNote, aboutMe: string): string {
  return `${CHAT_SYSTEM}\n\n${transcriptBlock(note, true)}\n\n${recordingBlock(note, aboutMe)}`;
}

export function recommendPrompt(note: PromptNote, catalog: Template[]): Prompt {
  const text = transcriptText(note.segments, note.speakers, false);
  const sample = text.length > 10_000 ? `${text.slice(0, 8_000)}\n…\n${text.slice(-2_000)}` : text;
  const list = catalog.map((t) => `${t.id}: ${t.name}. ${t.whenToUse}`).join('\n');
  return {
    system: `Pick the documents that would help most for a recording. Choose from the catalog only, by id. Reply with JSON only, in exactly this shape: {"recommendations":[{"id":"...","why":"one short sentence"}]}. Give three, best first.`,
    user: `<catalog>\n${list}\n</catalog>\n\n<transcript>\n${sample}\n</transcript>${note.context.trim() ? `\n\nContext: ${note.context.trim()}` : ''}\n\nPick three.`,
  };
}

export function translatePrompt(body: string, language: string): Prompt {
  const lang = languageName(language);
  return {
    system: `Translate a Markdown document into ${lang}. Keep the structure exactly: headings, lists, tables, bold, and every [mm:ss] citation in place. Keep names, numbers, dates and amounts exactly as written. Text in quotation marks is someone's exact words: translate it, and keep the original after it in parentheses. Reply with the translated document only.`,
    user: body,
  };
}

export const TEMPLATE_SYSTEM = `Design a document template for Earshot, an app that turns recordings into documents. Reply with JSON only, in this shape:
{"name": "...", "emoji": "one emoji", "category": "everyday|legal|meetings|sales|people|business|medical|education|research|media|builders|creative|faith|personal", "tagline": "under 70 characters", "whenToUse": "one sentence on the recording this fits", "role": "who writes it and what they notice that others miss", "goal": "what the reader can do once they have it", "sections": [{"title": "...", "format": "prose|bullets|numbered|table|keyvalue|checklist|quotes|timeline", "instruction": "what goes in this section, concretely"}]}
Use three to seven sections. Instructions must be specific to the recording type and say what to leave out. Do not repeat general rules about accuracy, citations or formatting; the app adds those.`;

export function timestampLabel(sec: number) {
  return `[${clock(sec)}]`;
}
