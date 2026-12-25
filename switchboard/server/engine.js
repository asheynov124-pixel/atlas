// Conversation logic: plain chat, the three duet modes, and the tools a
// model may use (an approval-gated terminal command, document edits, and
// image and video generation).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newId, isId } from './store.js';
import { streamModel, friendlyError, listModels, modelInfo, generateImage, editImage, generateVideo, IMAGE_FAST, IMAGE_DETAIL, VIDEO_MODEL, VIDEO_AUDIO_MODEL } from './providers.js';
import { imageEstimateUsd, imageUsageUsd, videoEstimateUsd } from './spend.js';
import { ACTION_TOOLS, REMEMBER_TOOL, actionReason, actionText, isAction, validAction } from './actions.js';

// The conversation the app opens on. Other models are workers inside a thread.
export const HOME_MODEL_ID = 'claude-opus-5-5';

const MAX_TOOL_ROUNDS = 15;
const MAX_TEXT = 400_000;
const MAX_DOC = 600_000;
const DOC_HISTORY = 40;
const DOC_MOVED = 'The document was changed somewhere else after this page loaded it.';
const LIVE_OUTPUT_CAP = 200_000;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const KINDS = ['chat', 'compare', 'debate', 'cowrite'];

// ---------------------------------------------------------------- tools

const TERMINAL_TOOL = {
  name: 'run_terminal_command',
  description:
    'Propose a shell command to run on the computer that hosts this app. The owner is shown the command and your reason, and it runs only if they approve; they may also edit or decline it. Each command runs in a fresh, non-interactive shell that starts in the working directory, so `cd` and variables do not carry over between calls: chain steps with && inside one command. The result is the combined output and the exit code.',
  input_schema: {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'The exact command line to run. It must not wait for keyboard input.' },
      reason: { type: 'string', description: 'One plain sentence for the owner: what this command does and why you want to run it.' },
    },
    required: ['command', 'reason'],
    additionalProperties: false,
  },
};

const MEDIA_TOOLS = [
  {
    name: 'generate_image',
    description:
      'Generate an image and save it in this workspace so it shows in the thread. Leave detail off for a fast image (OpenAI gpt-image-2.6-flare). Set detail when the picture needs fine detail (OpenAI gpt-image-2.6-sunburst). This does not make video.',
    input_schema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What the image should show.' },
        detail: { type: 'boolean', description: 'True for the detailed model. Omit or false for the fast model.' },
        size: { type: 'string', description: 'auto, 1024x1024, 1536x1024, 1024x1536, or another size in pixels whose sides are multiples of 16.' },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
  {
    name: 'edit_image',
    description:
      'Edit an image already saved in this workspace. A fast edit with no markup uses gpt-image-2.6-flare. Set detail, or pass markup_id, for gpt-image-2.6-sunburst. markup_id is a transparent PNG overlay, the same pixel size as the image, marking where the change goes. Do not send a mask.',
    input_schema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What should change, and what must stay the same.' },
        image_id: { type: 'string', description: 'The workspace media id of the image to edit.' },
        markup_id: { type: 'string', description: 'Optional workspace media id of a transparent PNG overlay guiding the edit.' },
        detail: { type: 'boolean', description: 'True when the edit needs the detailed model.' },
        size: { type: 'string', description: 'Output size. auto keeps the model\'s choice.' },
      },
      required: ['prompt', 'image_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'generate_video',
    description:
      'Generate a video and save the file in this workspace so it shows in the thread. A silent clip uses xAI grok-imagine-video-1.5. Set audio only when the clip needs generated sound; that uses Gemini Omni 1.2 Flash and the sound is part of the video. Do not use Sora or any OpenAI video model.',
    input_schema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What the clip should show. Mention the sound only when audio is true.' },
        audio: { type: 'boolean', description: 'True only when the clip needs generated audio.' },
        duration: { type: 'integer', description: 'Length in whole seconds. 1 to 15 for a silent clip, 3 to 15 when audio is true. Omit for 8.' },
        aspect_ratio: { type: 'string', description: '16:9 or 9:16.' },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
  },
];

const DOC_TOOLS = [
  {
    name: 'edit_document',
    description:
      'Replace one passage of the shared document, which opens beside the conversation. `old_text` must match the current document exactly (same wording, punctuation and line breaks) and must occur exactly once, so include enough surrounding text to make it unique. Use an empty `new_text` to delete the passage. Prefer this over rewriting the whole document.',
    input_schema: {
      type: 'object',
      properties: {
        old_text: { type: 'string', description: 'The exact passage to replace.' },
        new_text: { type: 'string', description: 'The text to put in its place.' },
      },
      required: ['old_text', 'new_text'],
      additionalProperties: false,
    },
  },
  {
    name: 'write_document',
    description: 'Replace the entire shared document with new content. It opens in the column beside the conversation. Use this for a first draft or a full rewrite; for smaller changes use edit_document.',
    input_schema: {
      type: 'object',
      properties: { content: { type: 'string', description: 'The complete new document, in Markdown.' } },
      required: ['content'],
      additionalProperties: false,
    },
  },
];

// ---------------------------------------------------------------- prompts
// System prompts are built only from values fixed for the life of a
// conversation. Models that sign their reasoning reject a request whose
// earlier turns no longer match what they originally saw.

function hostDescription() {
  const names = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' };
  return `${names[os.platform()] || os.platform()} (${os.arch()})`;
}

function ownerNotes(conv) {
  const notes = (conv.instructions || '').trim();
  return notes ? `\n\nStanding instructions from the owner:\n${notes}` : '';
}

function chatSystem(conv, withTerminal, modelId, withNative = false, withMedia = false, withDocuments = false) {
  const claude = typeof modelId === 'string' && modelId.startsWith('claude-');
  let text = claude
    ? 'You are Claude. This is a private conversation on the owner\'s own computer. Answer directly and use Markdown where it helps the reader.'
    : 'You are an assistant inside Switchboard, a private app its owner runs on their own computer to work with several AI models. Answer directly and use Markdown where it helps the reader.';
  if (withNative) {
    text += '\n\nYou can search the web, run code, and read and write files. Anthropic runs those, and each one is shown in this conversation. Use them when they answer the question better than a guess.';
  }
  if (withDocuments) {
    text +=
      '\n\nA document the owner will keep opens in a column beside this conversation, with before-and-after and undo. Use write_document for a first draft or a full rewrite and edit_document for a smaller change. Do not paste that document into the chat. Short answers stay in the conversation.';
  }
  if (withMedia) {
    text +=
      '\n\nYou can make images and video, and the files show up in this conversation and in the column beside it. generate_image uses OpenAI: leave detail off for a fast image (gpt-image-2.6-flare) and set detail when it needs fine detail (gpt-image-2.6-sunburst). edit_image changes an image already saved here. A markup overlay or a detailed edit uses gpt-image-2.6-sunburst. generate_video uses xAI grok-imagine-video-1.5. Set audio only when the clip needs generated sound; that uses Gemini Omni 1.2 Flash. Do not use Sora or any OpenAI video model. After a file is saved, include the Markdown or video tag from the tool result in your reply.';
  }
  if (withTerminal) {
    text += `\n\nYou can propose shell commands with the run_terminal_command tool. They run on the owner's computer, which is ${hostDescription()}. Nothing runs until the owner approves it, so propose one clear command at a time, prefer commands that only read before commands that change things, and never propose a command that needs interactive input. If a command is declined, do not propose it again; ask what they would like instead.`;
  }
  return text + ownerNotes(conv);
}

// The thread a scheduled check writes into. A send, a payment, or a delete
// uses the approval card. The shell is not the way those three happen.
function briefFollowSystem(conv) {
  return (
    'You are Claude. This thread is where a scheduled check tells the owner that something needs him. He is replying.\n\nA send, a payment, or a delete uses request_send, request_payment, or request_delete. Each one shows an approval card and waits for his yes. Do not say you already sent, paid, or deleted. Switchboard does not move money. A delete removes one library file with that exact name, and only after he approves. Do not use a shell command to send, pay, or delete.' +
    ownerNotes(conv)
  );
}

function cowriteSystem(conv) {
  return (
    'You are a writing partner inside Switchboard, a private app. You and the owner share one document, which opens in a column beside this conversation. The current document is given to you inside <document> tags whenever it has changed since you last saw it; after that, your own edits keep you up to date.\n\nWhen asked to draft, revise or cut, change the document itself with the edit_document and write_document tools instead of pasting text into the conversation. The owner sees each change as a before-and-after and can undo it. Keep your conversational replies short: say what you changed and flag anything the owner should decide. When asked only for an opinion or an explanation, answer in the conversation and leave the document alone.' +
    ownerNotes(conv)
  );
}

function debateSystem(conv, who) {
  const me = conv.settings.speakers[who];
  const other = conv.settings.speakers[who === 'a' ? 'b' : 'a'];
  const background = (conv.instructions || '').trim();
  return (
    `You are taking part in a structured exchange between two AI models, moderated by a person.\n\nYour name in this exchange is "${me.name}". The other participant is "${other.name}".\n\nYour brief: ${me.role.trim() || 'Discuss the topic on its merits.'}\n\n` +
    `Messages from the other participant arrive prefixed with [${other.name}]: and the moderator's with [Moderator]:. Write only your own contribution, with no name prefix. Engage with what was just said: concede good points, press on weak ones, and move the exchange forward instead of repeating yourself. Keep each turn to a few focused paragraphs unless your brief calls for more.` +
    (background ? `\n\nBackground from the moderator:\n${background}` : '')
  );
}

// ---------------------------------------------------------------- history

// Whether a saved turn holds this service's own blocks. Claude's are signed
// for Claude; the others belong to one connection.
function madeBy(raw, provider) {
  if (!raw) return false;
  return raw.kind === 'anthropic' ? provider.type === 'anthropic' : raw.providerId === provider.id;
}

// Turns stored messages into the sequence sent to a model. Every tool call
// must be followed by a result, so a call cut short (a crash, a stop) gets a
// stand-in result.
export function buildHistory(messages) {
  const out = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === 'user') {
      const text = m.sent || m.content;
      const last = out[out.length - 1];
      // A thread report is its own bubble, but the model has to see it as one
      // user turn with whatever the owner says next. Signed turns are left as
      // they were; only a report that has not been sent yet is joined.
      if (last?.role === 'user' && (m.report || last.report)) last.content += `\n\n${text}`;
      else out.push({ role: 'user', content: text, ...(m.report ? { report: true } : {}) });
    } else if (m.role === 'assistant') {
      const calls = m.toolCalls || [];
      const replay = m.raw?.kind === 'anthropic' && Array.isArray(m.raw.blocks) && m.raw.blocks.length;
      if (!m.content && !calls.length && !replay) continue;
      out.push({ role: 'assistant', content: m.content, toolCalls: calls, raw: m.raw || null });
      if (calls.length) {
        const next = messages[i + 1];
        const results = next?.role === 'tool' ? next.results : [];
        out.push({
          role: 'tool',
          results: calls.map(
            (call) =>
              results.find((r) => r.callId === call.id) || {
                callId: call.id,
                output: 'This tool call was interrupted before it produced a result.',
                isError: true,
              },
          ),
        });
        if (next?.role === 'tool') i++;
      }
    }
  }
  for (const item of out) delete item.report;
  return out;
}

function debateHistory(conv, who) {
  const speakers = conv.settings.speakers;
  const out = [];
  const pushUser = (text) => {
    const last = out[out.length - 1];
    if (last?.role === 'user') last.content += `\n\n${text}`;
    else out.push({ role: 'user', content: text });
  };
  for (const m of conv.messages) {
    if (m.role === 'user') pushUser(`[Moderator]: ${m.content}`);
    else if (m.role === 'assistant' && m.content) {
      if (m.speaker === who) out.push({ role: 'assistant', content: m.content, toolCalls: [], raw: m.raw || null });
      else pushUser(`[${speakers[m.speaker]?.name || 'Other'}]: ${m.content}`);
    }
  }
  if (out[out.length - 1]?.role !== 'user') pushUser('[Moderator]: Please continue.');
  return out;
}

function mergeServerCall(list, call) {
  const calls = list ? [...list] : [];
  const at = calls.findIndex((item) => item.id === call.id);
  if (at === -1) {
    calls.push(call);
    return calls;
  }
  const prev = calls[at];
  calls[at] = {
    ...prev,
    ...call,
    name: call.name || prev.name,
    input: call.input && Object.keys(call.input).length ? call.input : prev.input,
  };
  return calls;
}

// An approval, a card on the page, and the log all name a call by its id, so
// one id has to stand for one call in the whole conversation. A call whose id
// is missing or already taken gets a new one before it is stored or shown.
function withOwnIds(conv, calls, serverTools = []) {
  const taken = new Set((serverTools || []).map((call) => call.id));
  for (const m of conv.messages) {
    for (const call of [...(m.toolCalls || []), ...(m.serverTools || [])]) taken.add(call.id);
  }
  return calls.map((call) => {
    const id = typeof call.id === 'string' && call.id && !taken.has(call.id) ? call.id : newId('t');
    taken.add(id);
    return id === call.id ? call : { ...call, id };
  });
}

// Claude's own blocks are sent back as they came, so they carry the same ids.
function withCallIds(raw, calls) {
  if (raw?.kind !== 'anthropic' || !Array.isArray(raw.blocks)) return raw;
  let at = 0;
  return {
    ...raw,
    blocks: raw.blocks.map((block) => {
      const id = block.type === 'tool_use' ? calls[at++]?.id : null;
      return id && id !== block.id ? { ...block, id } : block;
    }),
  };
}

export function publicMessage(m) {
  const { raw, sent, ...rest } = m;
  return rest;
}

export function publicConversation(conv) {
  return { ...conv, messages: conv.messages.map(publicMessage) };
}

// ---------------------------------------------------------------- validation

function cleanModelRef(ref) {
  if (!ref || typeof ref !== 'object' || typeof ref.providerId !== 'string' || typeof ref.id !== 'string' || !ref.id.trim() || ref.id.length > 200) {
    throw new HttpError(400, 'Pick a model first.');
  }
  return { providerId: ref.providerId, id: ref.id.trim(), label: typeof ref.label === 'string' && ref.label ? ref.label.slice(0, 120) : ref.id.trim() };
}

function cleanSpeaker(s, fallbackName) {
  if (!s || typeof s !== 'object') throw new HttpError(400, 'Both participants need a model.');
  return {
    name: String(s.name || fallbackName).replace(/[\[\]\n]/g, '').trim().slice(0, 40) || fallbackName,
    role: String(s.role || '').slice(0, 4000),
    model: cleanModelRef(s.model),
  };
}

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

export function cleanSettings(kind, input, previous = {}) {
  const s = { ...previous };
  const src = input && typeof input === 'object' ? input : {};
  if (kind === 'chat' || kind === 'cowrite') {
    if (src.model !== undefined || !s.model) s.model = cleanModelRef(src.model);
    if (src.effort !== undefined) s.effort = EFFORTS.includes(src.effort) ? src.effort : null;
    if (kind === 'chat' && src.terminal !== undefined) s.terminal = Boolean(src.terminal);
    if (kind === 'chat' && s.terminal === undefined) s.terminal = false;
  } else if (kind === 'compare') {
    const lanes = src.lanes || {};
    s.lanes = {
      a: { model: lanes.a?.model !== undefined || !s.lanes?.a ? cleanModelRef(lanes.a?.model) : s.lanes.a.model },
      b: { model: lanes.b?.model !== undefined || !s.lanes?.b ? cleanModelRef(lanes.b?.model) : s.lanes.b.model },
    };
  } else if (kind === 'debate') {
    const sp = src.speakers || {};
    s.speakers = {
      a: sp.a !== undefined || !s.speakers?.a ? cleanSpeaker(sp.a, 'First voice') : s.speakers.a,
      b: sp.b !== undefined || !s.speakers?.b ? cleanSpeaker(sp.b, 'Second voice') : s.speakers.b,
    };
    if (s.speakers.a.name === s.speakers.b.name) s.speakers.b.name = `${s.speakers.b.name} (2)`;
    if (src.rounds !== undefined || s.rounds === undefined) s.rounds = Math.min(10, Math.max(1, Math.round(Number(src.rounds)) || 2));
    if (src.preset !== undefined) s.preset = String(src.preset).slice(0, 40);
  }
  return s;
}

// The home conversation is Claude Opus 5.5 on whichever Claude connection is
// present. The id is pinned when the live list has not caught up yet, so the
// request still asks Anthropic for that model.
export async function resolveHomeVoice(store) {
  const anthropic = store.config.providers.filter((p) => p.type === 'anthropic');
  if (!anthropic.length) throw new HttpError(400, 'Add a Claude connection to start. This conversation is Claude Opus 5.5.');
  for (const provider of anthropic) {
    const listed = (await listModels(provider)).models;
    const exact = listed.find((m) => m.id === HOME_MODEL_ID);
    const series = listed.find((m) => /^claude-opus-5/.test(m.id));
    const model = exact || series;
    if (model) return { providerId: provider.id, id: model.id, label: model.label || 'Claude Opus 5.5' };
  }
  return { providerId: anthropic[0].id, id: HOME_MODEL_ID, label: 'Claude Opus 5.5' };
}

// ---------------------------------------------------------------- engine

export class Engine {
  constructor({ store, runs, terminal, projects = null, tasks = null, spend = null, bots = null, dispatch = null }) {
    this.store = store;
    this.runs = runs;
    this.terminal = terminal;
    this.projects = projects;
    this.tasks = tasks;
    this.spend = spend;
    this.bots = bots;
    this.dispatch = dispatch;
    this.closing = false;
  }

  createConversation(kind, settings) {
    if (!KINDS.includes(kind)) throw new HttpError(400, 'Unknown conversation type.');
    const fields = { kind, settings: cleanSettings(kind, settings), instructions: this.store.settings.instructions || '' };
    if (kind === 'cowrite') fields.doc = { text: '', version: 0, history: [] };
    const conv = this.store.createConversation(fields);
    this.store.saveConversation(conv);
    return conv;
  }

  async forkLane(conv, lane) {
    if (conv.kind !== 'compare' || !['a', 'b'].includes(lane)) throw new HttpError(400, 'Only one side of a side-by-side comparison can be continued.');
    const messages = conv.messages
      .filter((m) => m.role === 'user' || m.lane === lane)
      .map((m) => {
        const copy = structuredClone(m);
        delete copy.lane;
        copy.id = newId('m');
        return copy;
      });
    const fork = this.store.createConversation({
      kind: 'chat',
      title: conv.title ? `${conv.title} (continued)`.slice(0, 80) : '',
      settings: cleanSettings('chat', { model: conv.settings.lanes[lane].model }),
      instructions: conv.instructions || '',
      messages,
    });
    await this.store.saveConversation(fork);
    return fork;
  }

  async #resolve(ref) {
    const provider = this.store.config.providers.find((p) => p.id === ref?.providerId);
    if (!provider) throw new HttpError(400, 'The connection this conversation used has been removed. Pick another model.');
    if (provider.type === 'anthropic' && !modelInfo(provider, ref.id)) await listModels(provider);
    return { provider, model: ref.id, ref };
  }

  // A scheduled thread and a bot thread have no model picker. When the
  // connection one was started with has been removed, it moves to the model a
  // new one would start with.
  async #resolveThread(conv) {
    const known = this.store.config.providers.some((p) => p.id === conv.settings.model?.providerId);
    if (!known && (conv.scheduler || conv.botId)) conv.settings.model = await resolveHomeVoice(this.store);
    return this.#resolve(conv.settings.model);
  }

  // ---- sending ----

  async send(conv, body) {
    if (this.runs.activeFor(conv.id)) throw new HttpError(409, 'This conversation is still working on the last message.');
    await this.projects?.flushInbox(conv);
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (text.length > MAX_TEXT) throw new HttpError(400, 'That message is too long to send in one piece.');

    if (conv.kind === 'chat' && conv.scheduler) {
      if (!text) throw new HttpError(400, 'Type a message first.');
      const target = await this.#resolveThread(conv);
      return this.#launch(conv, (run) => {
        if (!conv.messages.some((message) => message.role === 'user')) {
          const prompt = { id: newId('m'), role: 'user', content: 'Scheduled check.', scheduler: true, at: Date.now() };
          conv.messages.unshift(prompt);
          run.emit('user_message', { message: prompt });
        }
        this.#addUserMessage(conv, run, text);
        return this.#toolLoop(conv, run, target, this.#briefTools(conv));
      });
    }

    if (conv.kind === 'chat' && conv.botId) {
      if (!text) throw new HttpError(400, 'Type a message first.');
      const target = await this.#resolveThread(conv);
      return this.#launch(conv, (run) => {
        this.#addUserMessage(conv, run, text);
        return this.#toolLoop(conv, run, target, this.#botTools(conv));
      });
    }

    if (conv.kind === 'chat') {
      if (!text) throw new HttpError(400, 'Type a message first.');
      const target = await this.#resolve(conv.settings.model);
      await this.projects?.noteActivity(conv);
      const nativeTools = target.provider.type === 'anthropic' && target.model.startsWith('claude-');
      return this.#launch(conv, (run) => {
        const sent = this.#documentPreface(conv, text);
        this.#addUserMessage(conv, run, text, sent ? { sent } : {});
        return this.#toolLoop(conv, run, target, {
          system: () => chatSystem(conv, this.#terminalOn(conv), target.model, nativeTools, true, true) + (this.projects?.systemNote(conv) || '') + (this.dispatch?.systemNote(conv) || ''),
          tools: () => [...(this.#terminalOn(conv) ? [TERMINAL_TOOL] : []), ...MEDIA_TOOLS, ...DOC_TOOLS, ...(this.projects?.toolsFor(conv) || []), ...(this.dispatch?.toolsFor(conv) || [])],
          nativeTools,
          effort: conv.settings.effort,
        });
      });
    }

    if (conv.kind === 'cowrite') {
      if (!text) throw new HttpError(400, 'Type a message first.');
      const target = await this.#resolve(conv.settings.model);
      return this.#launch(conv, (run) => {
        const sent = this.#documentPreface(conv, text);
        this.#addUserMessage(conv, run, text, sent ? { sent } : {});
        return this.#toolLoop(conv, run, target, {
          system: () => cowriteSystem(conv) + (this.projects?.systemNote(conv) || '') + (this.dispatch?.systemNote(conv) || ''),
          tools: () => [...DOC_TOOLS, ...(this.projects?.toolsFor(conv) || []), ...(this.dispatch?.toolsFor(conv) || [])],
          effort: conv.settings.effort,
        });
      });
    }

    if (conv.kind === 'compare') {
      if (!text) throw new HttpError(400, 'Type a message first.');
      const lanes = { a: await this.#resolve(conv.settings.lanes.a.model), b: await this.#resolve(conv.settings.lanes.b.model) };
      return this.#launch(conv, async (run) => {
        this.#addUserMessage(conv, run, text);
        await Promise.all(
          ['a', 'b'].map((lane) => {
            const source = conv.messages.filter((m) => m.role === 'user' || m.lane === lane);
            return this.#streamTurn(conv, run, lanes[lane], {
              system: chatSystem(conv, false, lanes[lane].model) + (this.projects?.systemNote(conv) || ''),
              source,
              history: buildHistory(source),
              extra: { lane },
            });
          }),
        );
      });
    }

    if (conv.kind === 'debate') {
      const hasTopic = conv.messages.some((m) => m.role === 'user');
      if (!text && !hasTopic) throw new HttpError(400, 'Give the two models a topic or question to start from.');
      const targets = { a: await this.#resolve(conv.settings.speakers.a.model), b: await this.#resolve(conv.settings.speakers.b.model) };
      const rounds = Math.min(10, Math.max(1, Math.round(Number(body?.rounds)) || conv.settings.rounds || 2));
      return this.#launch(conv, async (run) => {
        if (text) this.#addUserMessage(conv, run, text, { speaker: 'mod' });
        const lastSpoke = [...conv.messages].reverse().find((m) => m.role === 'assistant' && m.content)?.speaker;
        // A moderator note addresses the room, so the usual order resumes.
        let who = lastSpoke === 'a' ? 'b' : 'a';
        for (let turn = 0; turn < rounds * 2 && !run.signal.aborted; turn++) {
          const msg = await this.#streamTurn(conv, run, targets[who], {
            system: debateSystem(conv, who) + (this.projects?.systemNote(conv) || ''),
            source: conv.messages.filter((m) => m.speaker === who),
            history: debateHistory(conv, who),
            extra: { speaker: who },
          });
          if (!msg || msg.error || msg.stop === 'stopped' || !msg.content) break;
          who = who === 'a' ? 'b' : 'a';
        }
      });
    }

    throw new HttpError(400, 'Unknown conversation type.');
  }

  #terminalOn(conv) {
    return Boolean(conv.settings.terminal) && this.store.settings.terminal.aiEnabled;
  }

  #briefTools(conv) {
    return {
      system: () => briefFollowSystem(conv),
      tools: () => [...(this.#terminalOn(conv) ? [TERMINAL_TOOL] : []), ...ACTION_TOOLS],
      nativeTools: false,
      effort: conv.settings.effort,
    };
  }

  // A bot has one job. It can propose a send, a payment, or a delete, and it
  // can append to its own log. It does not get a shell or the other tools.
  #botTools(conv) {
    return {
      system: () => this.bots?.promptFor(conv.botId) || 'This bot has been removed. Say so, and do not take any action.',
      tools: () => [REMEMBER_TOOL, ...ACTION_TOOLS],
      nativeTools: false,
      effort: conv.settings.effort,
    };
  }

  // The model only hears the document when it has changed since the model last saw it.
  #documentPreface(conv, text) {
    if (!conv.doc || conv.docSeen === conv.doc.version) return undefined;
    conv.docSeen = conv.doc.version;
    return conv.doc.text
      ? `[The shared document as it stands now:]\n<document>\n${conv.doc.text}\n</document>\n\n${text}`
      : `[The shared document is empty.]\n\n${text}`;
  }

  // Continues a project chat whose reply was still open when this process
  // started. The browser closing does not use this: that run is still here.
  async continue(conv, task = null) {
    if (!conv || conv.kind !== 'chat') return null;
    const live = this.runs.activeFor(conv.id);
    if (live) return live;
    if (!unfinished(conv)) return null;
    const target = await this.#resolveThread(conv);
    // A message can start a run while the model list is loading. That run
    // keeps the conversation. This one does not start a second.
    const begun = this.runs.activeFor(conv.id);
    if (begun) return begun;
    const nativeTools = target.provider.type === 'anthropic' && target.model.startsWith('claude-');
    return this.#launch(conv, (run) => this.#resumeChat(conv, run, target, nativeTools), { task });
  }

  #launch(conv, work, { task = null } = {}) {
    const existing = this.runs.activeFor(conv.id);
    if (existing) {
      if (!task) throw new HttpError(409, 'This conversation is still working on the last message.');
      return existing;
    }
    const run = this.runs.start(conv.id);
    run.replyFrom = conv.messages.length;
    const bound = task || this.tasks?.open(conv, run) || null;
    if (task && bound) this.tasks.watch(bound, run);
    this.store.pin(conv.id);
    (async () => {
      try {
        await work(run);
      } catch (err) {
        console.error('[engine]', err);
        if (!run.signal.aborted) {
          run.failed = true;
          run.failMessage = friendlyError(err);
          run.emit('run_error', { message: run.failMessage });
        }
      } finally {
        try {
          await this.projects?.flushInbox(conv, { exceptRun: run });
        } catch (err) {
          console.error('[engine] project report:', err.message);
        }
        if (!this.store.removed.has(conv.id)) {
          await this.store.saveConversation(conv).catch((err) => console.error('[engine] save failed:', err.message));
        }
        try {
          await this.tasks?.settle(conv, run);
        } catch (err) {
          console.error('[tasks]', err.message);
        }
        this.runs.finish(run);
        // A report can be queued after the flush above, while this run is still
        // the active one. Flush it before unpin: once unpinned, a cache miss can
        // evict this object and load an older copy from disk.
        if (!this.store.removed.has(conv.id)) {
          try {
            await this.projects?.flushInbox(conv);
          } catch (err) {
            console.error('[engine] project report:', err.message);
          }
        }
        this.store.unpin(conv.id);
      }
    })();
    return run;
  }

  // An approval card lives in memory, so a restart takes it down while the
  // message still says it needs a yes. This puts the same card back on a
  // thread that a scheduled check or a bot writes to. The check itself asked
  // for nothing after the answer, so no model is called for one of those.
  async reopenApproval(conv) {
    const last = conv?.messages?.at(-1);
    if (last?.role !== 'assistant' || last.stop !== 'tool' || this.runs.activeFor(conv.id)) return null;
    if (!(last.toolCalls || []).some((call) => isAction(call.name) || call.name === 'run_terminal_command')) return null;
    const asked = conv.messages.at(-2);
    if (!asked?.scheduler && !asked?.bot) return this.continue(conv);
    return this.#launch(conv, (run) => this.#answerCalls(conv, run, last));
  }

  // Carries out the calls of an assistant turn that a restart cut off, except
  // the ones whose effect is already here.
  async #answerCalls(conv, run, last) {
    const results = [];
    for (const call of last.toolCalls) {
      if (run.signal.aborted) {
        results.push({ callId: call.id, name: call.name, output: 'The owner stopped the run before this was carried out.', isError: true });
        continue;
      }
      const landed = landedDocument(conv, call)
        || (await this.projects?.alreadyLanded(conv, call))
        || landedMedia(conv, last, call)
        || (await landedApproval(this.store, conv, last, call))
        || null;
      results.push(landed || (await this.#runTool(conv, run, last, call)));
    }
    const toolMessage = { id: newId('m'), role: 'tool', results, at: Date.now() };
    conv.messages.push(toolMessage);
    run.emit('tool_message', { message: toolMessage });
    await this.store.saveConversation(conv);
  }

  async #resumeChat(conv, run, target, nativeTools) {
    const last = conv.messages.at(-1);
    if (last?.role === 'assistant' && last.stop === 'tool' && Array.isArray(last.toolCalls) && last.toolCalls.length) {
      await this.#answerCalls(conv, run, last);
      if (run.signal.aborted) return;
    }
    if (conv.botId) return this.#toolLoop(conv, run, target, this.#botTools(conv));
    if (conv.scheduler) return this.#toolLoop(conv, run, target, this.#briefTools(conv));
    return this.#toolLoop(conv, run, target, {
      system: () => chatSystem(conv, this.#terminalOn(conv), target.model, nativeTools, true, true) + (this.projects?.systemNote(conv) || '') + (this.dispatch?.systemNote(conv) || ''),
      tools: () => [...(this.#terminalOn(conv) ? [TERMINAL_TOOL] : []), ...MEDIA_TOOLS, ...DOC_TOOLS, ...(this.projects?.toolsFor(conv) || []), ...(this.dispatch?.toolsFor(conv) || [])],
      nativeTools,
      effort: conv.settings.effort,
    });
  }

  #addUserMessage(conv, run, text, extra = {}) {
    const preface = this.projects?.preface(conv) || '';
    if (preface) extra = { ...extra, sent: `${preface}\n\n${extra.sent || text}` };
    const message = { id: newId('m'), role: 'user', content: text, at: Date.now(), ...extra };
    conv.messages.push(message);
    run.emit('user_message', { message: publicMessage(message) });
    if (!conv.title) {
      const line = text.split('\n').find((l) => l.trim()) || text;
      conv.title = line.trim().length > 60 ? `${line.trim().slice(0, 57)}...` : line.trim();
      run.emit('title', { title: conv.title });
    }
    this.store.saveConversation(conv);
    return message;
  }

  // One model reply, streamed to the browser and then stored.
  async #streamTurn(conv, run, target, { system, source, history, tools = [], effort, nativeTools = false, extra = {} }) {
    // The app is stopping. No new model call is paid for; the saved
    // conversation carries on at the next start.
    if (this.closing) return new Promise(() => {});
    const msg = {
      id: newId('m'),
      role: 'assistant',
      content: '',
      thinking: '',
      model: { providerId: target.ref.providerId, id: target.model, label: target.ref.label || target.model, provider: target.provider.name },
      at: Date.now(),
      ...extra,
    };
    const tag = { messageId: msg.id, ...extra };
    run.emit('message_start', { message: msg });
    const addNotice = (text) => {
      msg.notice = msg.notice ? `${msg.notice}\n${text}` : text;
      run.emit('notice', { ...tag, text });
    };

    let plainer = false;
    try {
      const request = { provider: target.provider, model: target.model, system, messages: history, tools, effort, nativeTools, signal: run.signal, settings: this.store.settings };
      const stream = this.spend ? this.spend.meter(streamModel, request) : streamModel(request);
      for await (const ev of stream) {
        if (ev.type === 'text') {
          msg.content += ev.text;
          run.emit('delta', { ...tag, text: ev.text });
        } else if (ev.type === 'thinking') {
          msg.thinking += ev.text;
          run.emit('thinking', { ...tag, text: ev.text });
        } else if (ev.type === 'server_tool') {
          msg.serverTools = mergeServerCall(msg.serverTools, ev.call);
          run.emit('server_tool', { ...tag, call: ev.call });
        } else if (ev.type === 'notice') {
          addNotice(ev.text);
        } else if (ev.type === 'compat') {
          plainer = true;
        } else if (ev.type === 'done') {
          const d = ev.message;
          // The provider would not accept its own earlier turns back, and did
          // take them as plain text, so from here on that is how they are sent.
          if (plainer) for (const m of source || []) if (madeBy(m.raw, target.provider)) m.raw = null;
          msg.content = d.text;
          msg.thinking = d.thinking || msg.thinking;
          if (d.toolCalls.length) msg.toolCalls = withOwnIds(conv, d.toolCalls, d.serverTools);
          if (d.serverTools?.length) msg.serverTools = d.serverTools;
          msg.raw = withCallIds(d.raw, msg.toolCalls || []);
          msg.stop = d.stop;
          msg.usage = d.usage;
          if (d.servedBy) msg.servedBy = d.servedBy;
          if (d.stop === 'refusal') addNotice(`The model declined this request.${d.refusal?.explanation ? ` ${d.refusal.explanation}` : ''}`);
          else if (d.stop === 'max_tokens') addNotice(d.truncatedToolCall ? 'The reply was cut off at the model\'s length limit before it finished an action, so the action was not carried out.' : 'The reply was cut off at the model\'s length limit.');
        }
      }
      if (!msg.stop) msg.stop = 'end';
    } catch (err) {
      if (run.signal.aborted) {
        msg.stop = 'stopped';
      } else {
        msg.stop = 'error';
        msg.error = friendlyError(err);
        console.warn(`[engine] ${target.provider.name}/${target.model}: ${msg.error}`);
      }
    }

    if (msg.serverTools?.length) this.#collectFiles(conv, run, msg.serverTools);
    if (msg.stop === 'stopped' && !msg.content) {
      run.emit('message_drop', tag);
      return null;
    }
    if (!msg.thinking) delete msg.thinking;
    conv.messages.push(msg);
    run.emit('message_end', { message: publicMessage(msg) });
    await this.store.saveConversation(conv);
    return msg;
  }

  // Reply, run any tools it asked for, feed the results back, and repeat
  // until the model answers without asking for more.
  async #toolLoop(conv, run, target, { system, tools, effort, nativeTools = false }) {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const msg = await this.#streamTurn(conv, run, target, {
        system: system(),
        tools: tools(),
        effort,
        nativeTools,
        source: conv.messages,
        history: buildHistory(conv.messages),
      });
      if (!msg || run.signal.aborted) return;
      // Anthropic paused a long tool turn and will continue it in the same thread.
      if (msg.stop === 'pause') continue;
      if (msg.stop !== 'tool') return;

      const results = [];
      for (const call of msg.toolCalls) {
        results.push(
          run.signal.aborted
            ? { callId: call.id, name: call.name, output: 'The owner stopped the run before this was carried out.', isError: true }
            : await this.#runTool(conv, run, msg, call),
        );
      }
      const toolMessage = { id: newId('m'), role: 'tool', results, at: Date.now() };
      conv.messages.push(toolMessage);
      run.emit('tool_message', { message: toolMessage });
      await this.store.saveConversation(conv);
      if (run.signal.aborted) return;
    }
    run.failed = true;
    run.failMessage = `Stopped after ${MAX_TOOL_ROUNDS} rounds of actions in one reply. Send another message to let the model carry on.`;
    run.emit('run_error', { message: run.failMessage });
  }

  async #runTool(conv, run, msg, call) {
    const base = { callId: call.id, name: call.name };
    const invalid = (hint) => ({
      ...base,
      output: JSON.stringify({ INVALID_JSON: call.rawInput ?? JSON.stringify(call.input ?? {}), error: hint }),
      isError: true,
    });

    if (call.name === 'run_terminal_command' && conv.kind === 'chat') {
      const command = typeof call.input?.command === 'string' ? call.input.command.trim() : '';
      if (call.invalid || !command) return invalid('Send an object with a non-empty "command" string and a "reason" string.');
      return this.#runCommand(conv, run, msg, call, command, typeof call.input.reason === 'string' ? call.input.reason.trim() : '');
    }

    if ((conv.scheduler || conv.botId) && isAction(call.name)) {
      if (!validAction(call)) return invalid('Send the fields that action requires, including a reason.');
      return this.#runAction(conv, run, msg, call);
    }

    if (conv.botId && call.name === 'remember') {
      const note = typeof call.input?.note === 'string' ? call.input.note.trim() : '';
      if (call.invalid || !note) return invalid('Send an object with a non-empty "note" string.');
      const line = await this.bots?.remember(conv.botId, note);
      if (!line) return { ...base, output: 'This bot is gone, so nothing was written to its log.', isError: true };
      return { ...base, output: 'Saved to this bot\'s work log.', isError: false };
    }

    if ((conv.kind === 'cowrite' || conv.kind === 'chat') && call.name === 'edit_document') {
      const { old_text: oldText, new_text: newText } = call.input || {};
      if (call.invalid || typeof oldText !== 'string' || typeof newText !== 'string' || !oldText) {
        return invalid('Send an object with a non-empty "old_text" string and a "new_text" string.');
      }
      ensureDoc(conv);
      const count = conv.doc.text.split(oldText).length - 1;
      if (count === 0) {
        return { ...base, output: 'No change made: old_text was not found. It must match the document exactly, including punctuation and line breaks.', isError: true };
      }
      if (count > 1) {
        return { ...base, output: `No change made: old_text appears ${count} times. Include more of the surrounding text so it matches exactly one place.`, isError: true };
      }
      const at = conv.doc.text.indexOf(oldText);
      return this.#applyDoc(conv, run, base, conv.doc.text.slice(0, at) + newText + conv.doc.text.slice(at + oldText.length), 'Edit applied.');
    }

    if ((conv.kind === 'cowrite' || conv.kind === 'chat') && call.name === 'write_document') {
      if (call.invalid || typeof call.input?.content !== 'string') return invalid('Send an object with a "content" string.');
      ensureDoc(conv);
      return this.#applyDoc(conv, run, base, call.input.content, 'Document replaced.');
    }

    if (conv.kind === 'chat' && (call.name === 'generate_image' || call.name === 'edit_image' || call.name === 'generate_video')) {
      return this.#runMedia(conv, run, call, base);
    }

    if (this.dispatch?.handles(call.name)) return this.dispatch.runTool(conv, run, call);
    if (this.projects?.handles(call.name)) return this.projects.runTool(conv, run, call);

    return { ...base, output: `There is no tool named "${call.name}" in this conversation.`, isError: true };
  }

  connection(preset) {
    return this.store.config.providers.find((p) => p.preset === preset) || null;
  }

  loadMedia(id) {
    if (!isId(id)) return null;
    const dir = path.join(this.store.dir, 'media');
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return null;
    }
    const name = names.find((entry) => entry.startsWith(`${id}.`) && /^[a-z0-9_]{6,40}\.(png|jpe?g|webp|gif)$/.test(entry));
    if (!name) return null;
    const file = path.join(dir, name);
    if (path.dirname(file) !== dir) return null;
    const ext = name.slice(name.lastIndexOf('.') + 1);
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext];
    return { bytes: fs.readFileSync(file), mime, filename: name };
  }

  saveMedia(bytes, ext) {
    const id = newId('med');
    const dir = path.join(this.store.dir, 'media');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const name = `${id}.${ext}`;
    fs.writeFileSync(path.join(dir, name), bytes, { mode: 0o600 });
    return { id, url: `/media/${name}` };
  }

  // Counts one picture or clip. `price` is used unless the service names its own.
  #paid(price, model, provider, signal, work) {
    if (!this.spend) return work(() => {});
    return this.spend.job({ usd: price, model, provider: provider.name, signal }, (charge) => work(({ usd, usage }) => charge(usd ?? imageUsageUsd(usage))));
  }

  async #runMedia(conv, run, call, base) {
    try {
      this.spend?.assertRoom();
      if (run.signal.aborted) return { ...base, output: 'Stopped before the file was saved.', isError: true };
      const prompt = typeof call.input?.prompt === 'string' ? call.input.prompt.trim() : '';
      if (call.invalid || !prompt) return { ...base, output: 'Send an object with a non-empty "prompt" string.', isError: true };

      if (call.name === 'generate_video') {
        const audio = call.input?.audio === true;
        const provider = this.connection(audio ? 'gemini' : 'xai');
        if (!provider) {
          return {
            ...base,
            output: audio ? 'Add a Gemini connection to generate a clip with audio.' : 'Add a Grok (xAI) connection to generate video.',
            isError: true,
          };
        }
        run.emit('tool_output', { callId: call.id, text: audio ? 'Generating video with audio…\n' : 'Generating video…\n' });
        const duration = call.input?.duration;
        const video = await this.#paid(videoEstimateUsd({ audio, duration }), audio ? VIDEO_AUDIO_MODEL : VIDEO_MODEL, provider, run.signal, (onBilled) => generateVideo({
          provider,
          prompt,
          audio,
          duration,
          aspectRatio: call.input?.aspect_ratio,
          signal: run.signal,
          onBilled,
        }));
        const saved = this.saveMedia(video.bytes, video.ext);
        const tag = `<video src="${saved.url}" controls></video>`;
        const artifact = this.#addFileArtifact(conv, {
          key: `call:${call.id}`,
          callId: call.id,
          kind: 'video',
          title: prompt.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Video',
          url: saved.url,
          mediaId: saved.id,
          alt: prompt.slice(0, 140),
          model: video.model,
          mime: video.mime,
        });
        run.emit('artifact', { artifact });
        await this.store.saveConversation(conv);
        return {
          ...base,
          output: `Saved with ${video.model}.\nMedia id: ${saved.id}\nInclude this in your reply so the clip stays visible:\n\n${tag}`,
          isError: false,
          meta: { media: { kind: 'video', url: saved.url, alt: prompt.slice(0, 140), model: video.model }, artifactId: artifact.id },
        };
      }

      const openai = this.connection('openai');
      if (!openai) return { ...base, output: 'Add an OpenAI connection to generate or edit images.', isError: true };
      const detail = call.input?.detail === true;
      const size = call.input?.size;
      let image;
      if (call.name === 'edit_image') {
        const source = this.loadMedia(call.input?.image_id);
        if (!source) return { ...base, output: 'That image is not in this workspace. Use the media id from an earlier image.', isError: true };
        let markup;
        if (call.input?.markup_id) {
          markup = this.loadMedia(call.input.markup_id);
          if (!markup) return { ...base, output: 'That markup overlay is not in this workspace.', isError: true };
        }
        const fine = detail || Boolean(markup);
        const price = imageEstimateUsd({ prompt, detail: fine, size, images: markup ? 2 : 1 });
        image = await this.#paid(price, fine ? IMAGE_DETAIL : IMAGE_FAST, openai, run.signal, (onBilled) => editImage({ provider: openai, prompt, image: source, markup, detail, size, signal: run.signal, onBilled }));
      } else {
        const price = imageEstimateUsd({ prompt, detail, size });
        image = await this.#paid(price, detail ? IMAGE_DETAIL : IMAGE_FAST, openai, run.signal, (onBilled) => generateImage({ provider: openai, prompt, detail, size, signal: run.signal, onBilled }));
      }
      const saved = this.saveMedia(image.bytes, image.ext);
      const alt = prompt.replace(/[\[\]\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140) || 'image';
      const markdown = `![${alt}](${saved.url})`;
      const artifact = this.#addFileArtifact(conv, {
        key: `call:${call.id}`,
        callId: call.id,
        kind: 'image',
        title: alt.slice(0, 80) || 'Image',
        url: saved.url,
        mediaId: saved.id,
        alt,
        model: image.model,
        mime: image.mime,
      });
      run.emit('artifact', { artifact });
      await this.store.saveConversation(conv);
      return {
        ...base,
        output: `Saved with ${image.model}.\nMedia id: ${saved.id}\nInclude this in your reply so the image stays visible:\n\n${markdown}`,
        isError: false,
        meta: { media: { kind: 'image', url: saved.url, alt, model: image.model }, artifactId: artifact.id },
      };
    } catch (err) {
      if (run.signal.aborted) return { ...base, output: 'Stopped before the file was saved.', isError: true };
      return { ...base, output: friendlyError(err), isError: true };
    }
  }

  #applyDoc(conv, run, base, text, okMessage) {
    if (text.length > MAX_DOC) return { ...base, output: 'No change made: the document would be too long.', isError: true };
    ensureDoc(conv);
    setDocument(conv, text);
    conv.docSeen = conv.doc.version;
    const state = documentState(conv);
    run.emit('doc_update', state);
    return { ...base, output: okMessage, isError: false, meta: { version: conv.doc.version } };
  }

  // Files Anthropic's own tools produced, and anything else with text we can show.
  // Image and video files are recorded where they are saved.
  #collectFiles(conv, run, calls) {
    const opened = [];
    const add = (fields) => {
      const artifact = this.#addFileArtifact(conv, fields);
      opened.push(artifact);
      return artifact.id;
    };
    for (const call of calls) {
      if (call.pending || call.isError) continue;
      if (call.name === 'text_editor_code_execution' && typeof call.input?.file_text === 'string' && call.input.file_text) {
        const filename = fileBase(call.input.path) || 'File';
        call.artifactId = add({
          key: `path:${String(call.input.path || filename)}`,
          kind: 'file',
          title: filename,
          filename,
          text: call.input.file_text.slice(0, MAX_DOC),
        });
      }
      for (const file of call.files || []) {
        if (!file || (!file.filename && !file.preview && !file.id)) continue;
        const filename = file.filename || 'File';
        file.artifactId = add({
          key: `file:${file.id || filename}`,
          kind: 'file',
          title: filename,
          filename,
          mime: file.mimeType || '',
          sizeBytes: file.sizeBytes,
          text: typeof file.preview === 'string' ? file.preview : '',
        });
      }
    }
    for (const artifact of opened) run.emit('artifact', { artifact });
  }

  #addFileArtifact(conv, fields) {
    conv.artifacts ||= [];
    const now = Date.now();
    let row = fields.key ? conv.artifacts.find((item) => item.key === fields.key) : null;
    if (row) {
      const id = row.id;
      const createdAt = row.createdAt;
      Object.assign(row, fields, { id, createdAt, updatedAt: now });
    } else {
      row = { id: newId('art'), createdAt: now, updatedAt: now, text: '', ...fields };
      conv.artifacts.push(row);
      const files = conv.artifacts.filter((item) => item.kind !== 'document');
      if (files.length > 40) {
        const drop = conv.artifacts.findIndex((item) => item.kind !== 'document');
        if (drop >= 0) conv.artifacts.splice(drop, 1);
      }
    }
    return publicArtifact(row);
  }

  // A scheduled check writes here only when something needs him. The conversation
  // is not a project task, so closing the browser does not change it: the run
  // stays in this process, the same way any other reply does.
  async deliverToBot({ content, actions = [], conversationId }) {
    try {
      const conv = conversationId ? await this.store.getConversation(conversationId) : null;
      if (!conv?.botId) return null;
      return await this.deliverBrief({ voice: conv.settings?.model, content, actions, conversation: conv });
    } catch (err) {
      // The routine keeps the message and tries this post again. A throw here
      // would drop it, and the slot has already been used.
      console.error('[engine] bot delivery', err.message || err);
      return null;
    }
  }

  async deliverBrief({ voice, content, actions = [], conversationId = null, conversation = null }) {
    let calls = (actions || []).filter((call) => validAction(call));
    const text = typeof content === 'string' ? content.trim() : '';
    const body = text || (calls.length ? 'This needs your approval.' : '');
    if (!body && !calls.length) return null;
    const conv = conversation || (await this.#schedulerConversation(voice, conversationId));
    if (!conv) return null;
    if (this.runs.activeFor(conv.id)) return { conversation: conv, busy: true };
    calls = withOwnIds(conv, calls);
    const target = await this.#resolveThread(conv);
    const run = this.#launch(conv, async (inner) => {
      if (!conv.title) {
        const line = body.split('\n').find((item) => item.trim()) || 'Needs you';
        conv.title = line.trim().length > 60 ? `${line.trim().slice(0, 57)}...` : line.trim();
        inner.emit('title', { title: conv.title });
      }
      // Claude rejects a thread whose first message is not from the user. The
      // check is stored as his reply, so the turn he can answer has to come first.
      const prompt = conv.botId
        ? { id: newId('m'), role: 'user', content: 'Routine.', bot: true, at: Date.now() }
        : { id: newId('m'), role: 'user', content: 'Scheduled check.', scheduler: true, at: Date.now() };
      conv.messages.push(prompt);
      inner.emit('user_message', { message: prompt });
      const msg = {
        id: newId('m'),
        role: 'assistant',
        content: body,
        model: { providerId: target.ref.providerId, id: target.model, label: target.ref.label || target.model, provider: target.provider.name },
        at: Date.now(),
        stop: calls.length ? 'tool' : 'end',
        ...(calls.length ? { toolCalls: calls } : {}),
      };
      conv.messages.push(msg);
      inner.emit('message_start', { message: msg });
      inner.emit('message_end', { message: publicMessage(msg) });
      await this.store.saveConversation(conv);
      if (!calls.length || inner.signal.aborted) return;
      const results = [];
      for (const call of calls) {
        results.push(
          inner.signal.aborted
            ? { callId: call.id, name: call.name, output: 'The owner stopped the run before this was carried out.', isError: true }
            : await this.#runTool(conv, inner, msg, call),
        );
      }
      const toolMessage = { id: newId('m'), role: 'tool', results, at: Date.now() };
      conv.messages.push(toolMessage);
      inner.emit('tool_message', { message: toolMessage });
      await this.store.saveConversation(conv);
    });
    return { conversation: conv, run };
  }

  async #schedulerConversation(voice, conversationId) {
    if (conversationId) {
      const existing = await this.store.getConversation(conversationId);
      if (existing?.scheduler) return existing;
    }
    if (!voice?.providerId || !voice?.id) return null;
    const conv = this.store.createConversation({
      kind: 'chat',
      title: '',
      scheduler: true,
      settings: cleanSettings('chat', { model: voice, terminal: false }),
      instructions: this.store.settings.instructions || '',
    });
    conv.scheduler = true;
    return conv;
  }

  async #runAction(conv, run, msg, call) {
    const base = { callId: call.id, name: call.name };
    const proposed = actionText(call);
    const reason = actionReason(call);
    const kind = call.name === 'request_payment' ? 'payment' : call.name === 'request_delete' ? 'delete' : 'send';
    const approvalId = newId('a');
    const audit = { kind: 'ai_action', action: kind, conversation: conv.id, callId: call.id, approvalId, model: `${msg.model.provider} / ${msg.model.id}`, proposed, reason };
    run.emit('approval_request', { approvalId, messageId: msg.id, callId: call.id, command: proposed, reason, action: kind });
    const answer = notBlank(await this.runs.waitForApproval(run, approvalId));
    if (answer.decision !== 'approve') {
      run.emit('approval_resolved', { approvalId, callId: call.id, decision: 'denied', action: kind });
      this.store.appendAudit({ ...audit, decision: 'denied', note: answer.note || '' });
      const verb = kind === 'payment' ? 'payment' : kind === 'delete' ? 'delete' : 'send';
      return {
        ...base,
        output: `The owner declined this ${verb}.${answer.note ? ` Their note: ${answer.note}` : ''}`,
        isError: true,
        meta: { action: kind, command: proposed, decision: 'denied', note: answer.note || '' },
      };
    }
    const finalText = answer.command ?? proposed;
    const edited = finalText !== proposed;
    run.emit('approval_resolved', { approvalId, callId: call.id, decision: 'approved', command: finalText, edited, action: kind });
    await this.store.appendAudit({ ...audit, decision: 'approved', phase: 'started', final: finalText, edited });
    const outcome = await this.#carryOut(kind, call, finalText, edited);
    await this.store.appendAudit({ ...audit, decision: 'approved', final: finalText, edited, carriedOut: outcome.carriedOut, outcome: outcome.output });
    return {
      ...base,
      output: outcome.output,
      isError: outcome.isError,
      meta: { action: kind, command: finalText, decision: 'approved', edited, carriedOut: outcome.carriedOut },
    };
  }

  // A yes is the gate. Mail is not connected, and this server does not move
  // money. A delete removes one library file only when the name matches once.
  async #carryOut(kind, call, finalText, edited) {
    if (kind === 'delete') {
      const name = edited ? finalText : String(call.input?.what || finalText).trim();
      const hits = this.projects?.findLibraryFiles?.(name) || [];
      if (hits.length !== 1) {
        const why = hits.length === 0 ? `No library file is named "${name}".` : `More than one library file is named "${name}".`;
        return { output: `You approved this delete. Nothing was deleted. ${why}`, isError: true, carriedOut: false };
      }
      const { project, file } = hits[0];
      const removed = await this.projects.deleteFile(project, file.id);
      if (!removed) return { output: `You approved this delete. Nothing was deleted. "${file.name}" is no longer in the library.`, isError: true, carriedOut: false };
      return { output: `Deleted "${file.name}" from ${project.title || 'the project'} library.`, isError: false, carriedOut: true };
    }
    if (kind === 'payment') {
      return { output: 'You approved this payment. Nothing was paid: Switchboard does not move money.', isError: false, carriedOut: false };
    }
    return { output: 'You approved this send. Nothing was sent: no mail account is connected.', isError: false, carriedOut: false };
  }

  async #runCommand(conv, run, msg, call, command, reason) {
    const base = { callId: call.id, name: call.name };
    const approvalId = newId('a');
    const audit = { kind: 'ai_command', conversation: conv.id, callId: call.id, approvalId, model: `${msg.model.provider} / ${msg.model.id}`, proposed: command, reason };

    run.emit('approval_request', { approvalId, messageId: msg.id, callId: call.id, command, reason });
    const answer = notBlank(await this.runs.waitForApproval(run, approvalId));

    if (answer.decision !== 'approve') {
      run.emit('approval_resolved', { approvalId, callId: call.id, decision: 'denied' });
      this.store.appendAudit({ ...audit, decision: 'denied', note: answer.note || '' });
      return {
        ...base,
        output: `The owner declined to run this command.${answer.note ? ` Their note: ${answer.note}` : ''}`,
        isError: true,
        meta: { command, decision: 'denied', note: answer.note || '' },
      };
    }
    // The master switch may have been turned off while the request waited.
    if (!this.#terminalOn(conv)) {
      run.emit('approval_resolved', { approvalId, callId: call.id, decision: 'denied' });
      this.store.appendAudit({ ...audit, decision: 'blocked', note: 'Commands from models are switched off in Settings.' });
      return { ...base, output: 'Commands from models are switched off in Settings.', isError: true, meta: { command, decision: 'denied' } };
    }

    const finalCommand = answer.command ?? command;
    const edited = finalCommand !== command;
    run.emit('approval_resolved', { approvalId, callId: call.id, decision: 'approved', command: finalCommand, edited });
    // Written before it starts. If this process ends while the command runs,
    // the log still says so, and a restarted turn does not offer it again.
    await this.store.appendAudit({ ...audit, decision: 'approved', phase: 'started', ran: finalCommand, edited });

    let streamed = 0;
    const result = await this.terminal.runOnce(finalCommand, {
      signal: run.signal,
      onChunk: (text) => {
        if (streamed > LIVE_OUTPUT_CAP) return;
        streamed += text.length;
        run.emit('tool_output', { callId: call.id, text });
      },
    });
    await this.store.appendAudit({
      ...audit,
      decision: 'approved',
      ran: finalCommand,
      edited,
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      stopped: result.stopped,
      durationMs: result.durationMs,
      cwd: result.cwd,
    });

    const status = result.timedOut
      ? `[stopped: still running after ${this.store.settings.terminal.timeoutSec} seconds]`
      : result.stopped
        ? '[stopped by the owner]'
        : `[exit code ${result.exitCode ?? 'unknown'}]`;
    const parts = [];
    if (edited) parts.push(`[The owner edited the command before running it. What ran: ${finalCommand}]`);
    parts.push(result.output.trimEnd() || '(no output)');
    parts.push(status);
    return {
      ...base,
      output: parts.join('\n'),
      isError: result.exitCode !== 0,
      meta: {
        command: finalCommand,
        proposed: command,
        decision: 'approved',
        edited,
        exitCode: result.exitCode,
        timedOut: result.timedOut,
        stopped: result.stopped,
        durationMs: result.durationMs,
        cwd: result.cwd,
      },
    };
  }

  // ---- the shared document (co-write) ----

  // `version` is the stored version the page's text started from. A save from
  // an older one is refused, so two open pages cannot undo each other's work.
  // `replace` is the owner choosing his text over a newer one. `keep` is for a
  // page that is closing and cannot show a refusal: its text is kept as a file.
  async editDocument(conv, text, { version, replace = false, keep = false } = {}) {
    if (conv.kind !== 'cowrite' && conv.kind !== 'chat') throw new HttpError(400, 'This conversation has no document.');
    if (typeof text !== 'string' || text.length > MAX_DOC) throw new HttpError(400, 'That document is too long.');
    const known = Number.isInteger(version);
    const working = this.runs.activeFor(conv.id);
    if (working || (known && version !== (conv.doc?.version || 0) && text !== conv.doc?.text)) {
      if (keep && text !== (conv.doc?.text || '') && !conv.artifacts?.some((art) => art.unsaved && art.text === text)) {
        this.#addFileArtifact(conv, { kind: 'file', title: 'Unsaved document text', filename: 'unsaved-text.md', text, unsaved: true });
        await this.store.saveConversation(conv);
      }
      throw new HttpError(409, working ? 'The model is working on the document. Wait for it to finish, or stop it.' : DOC_MOVED);
    }
    ensureDoc(conv);
    setDocument(conv, text, { by: 'owner', coalesce: known && !replace });
    return this.store.saveConversation(conv);
  }

  async undoDocument(conv, { version } = {}) {
    if ((conv.kind !== 'cowrite' && conv.kind !== 'chat') || !conv.doc) throw new HttpError(400, 'This conversation has no document.');
    if (this.runs.activeFor(conv.id)) throw new HttpError(409, 'The model is working on the document. Wait for it to finish, or stop it.');
    if (Number.isInteger(version) && version !== conv.doc.version) throw new HttpError(409, DOC_MOVED);
    const previous = conv.doc.history.pop();
    if (!previous) throw new HttpError(400, 'There is nothing to undo.');
    conv.doc.text = previous.text;
    conv.doc.version += 1;
    conv.doc.savedAt = Date.now();
    conv.doc.lastBy = 'owner';
    return this.store.saveConversation(conv);
  }
}

export function documentTitle(text) {
  const heading = /^#{1,6}\s+(.+)$/m.exec(text || '');
  const line = (heading?.[1] || String(text || '').split('\n').find((item) => item.trim()) || 'Document').replace(/^#+\s*/, '').trim();
  return line.slice(0, 80) || 'Document';
}

// What the column needs in order to show the document, its previous version, and undo.
export function documentState(conv) {
  const doc = conv.doc || { text: '', version: 0, history: [] };
  const prev = doc.history?.length ? doc.history[doc.history.length - 1].text : null;
  return {
    text: doc.text,
    version: doc.version,
    canUndo: Boolean(doc.history?.length),
    before: prev != null && prev !== doc.text ? prev : null,
    title: documentTitle(doc.text),
  };
}

function ensureDoc(conv) {
  if (!conv.doc) conv.doc = { text: '', version: 0, history: [] };
  return conv.doc;
}

function fileBase(value) {
  const name = String(value || '').split(/[/\\]/).filter(Boolean).pop() || '';
  return name.slice(0, 120);
}

function publicArtifact(art) {
  const { key, ...rest } = art;
  return rest;
}

// The document already shows this edit, so a restarted turn must not apply it again.
function landedDocument(conv, call) {
  if (!conv?.doc || !call?.name) return null;
  const base = { callId: call.id, name: call.name, isError: false };
  if (call.name === 'write_document' && typeof call.input?.content === 'string' && conv.doc.text === call.input.content) {
    return { ...base, output: 'Document replaced.' };
  }
  if (call.name === 'edit_document') {
    const oldText = call.input?.old_text;
    const newText = call.input?.new_text;
    if (typeof oldText !== 'string' || !oldText || typeof newText !== 'string') return null;
    if (editAlreadyLanded(conv.doc, oldText, newText)) return { ...base, output: 'Edit applied.' };
  }
  return null;
}

// Some models number their calls from zero in every reply, so a file from
// before this message belongs to an earlier call with the same id.
function landedMedia(conv, last, call) {
  if (!call?.id || (call.name !== 'generate_image' && call.name !== 'edit_image' && call.name !== 'generate_video')) return null;
  const art = (conv.artifacts || []).find((item) => item.callId === call.id || item.key === `call:${call.id}`);
  if (!art?.url || !art.mediaId) return null;
  if ((art.updatedAt || art.createdAt || Infinity) < (last.at || 0)) return null;
  const base = { callId: call.id, name: call.name, isError: false };
  if (art.kind === 'video') {
    return {
      ...base,
      output: `Saved with ${art.model}.\nMedia id: ${art.mediaId}\nInclude this in your reply so the clip stays visible:\n\n<video src="${art.url}" controls></video>`,
      meta: { media: { kind: 'video', url: art.url, alt: art.alt, model: art.model }, artifactId: art.id },
    };
  }
  const alt = art.alt || 'image';
  return {
    ...base,
    output: `Saved with ${art.model}.\nMedia id: ${art.mediaId}\nInclude this in your reply so the image stays visible:\n\n![${alt}](${art.url})`,
    meta: { media: { kind: 'image', url: art.url, alt, model: art.model }, artifactId: art.id },
  };
}

// What the owner already said yes to in this very message, from the log. The
// same id is not enough: it has to be the same request, asked no earlier.
async function landedApproval(store, conv, last, call) {
  const asked = approvalOf(call);
  if (!asked || !call.id) return null;
  const rows = (await store.readAudit(500)).filter(
    (entry) =>
      entry.kind === asked.kind &&
      entry.decision === 'approved' &&
      entry.callId === call.id &&
      entry.conversation === conv.id &&
      entry.at >= (last.at || 0) &&
      (asked.worker ? entry.worker === asked.worker && String(entry.proposed).endsWith(`: ${asked.text}`) : entry.proposed === asked.text),
  );
  const done = rows.find((entry) => entry.phase !== 'started');
  const hit = done || rows[0];
  if (!hit) return null;
  const base = { callId: call.id, name: call.name };
  if (asked.kind === 'ai_worker') {
    return {
      ...base,
      output: 'You approved this worker before a restart, so it was not started again. If it finished, its result is in the project\'s Workers list.',
      isError: true,
      meta: { command: hit.proposed, decision: 'approved', edited: false, unknown: true },
    };
  }
  if (asked.kind === 'ai_action') {
    return {
      ...base,
      output: done ? hit.outcome || 'You approved this before a restart.' : 'You approved this just before a restart. It may or may not have been carried out. Check before asking for it again.',
      isError: !done || (hit.action === 'delete' && !hit.carriedOut),
      meta: { action: hit.action, command: hit.final || hit.proposed, decision: 'approved', edited: Boolean(hit.edited), carriedOut: Boolean(hit.carriedOut) },
    };
  }
  const ran = hit.ran || hit.proposed || '';
  const status = hit.timedOut ? '[stopped: timed out]' : hit.stopped ? '[stopped by the owner]' : `[exit code ${hit.exitCode ?? 'unknown'}]`;
  return {
    ...base,
    isError: !done || hit.exitCode !== 0,
    output: done
      ? `This command already ran. Its output was not kept.\n${ran}\n${status}`
      : `This command was approved and started, then Switchboard restarted before it finished. It may have run in full, in part, or still be running. Check before asking to run it again.\n${ran}`,
    meta: {
      command: ran,
      proposed: hit.proposed,
      decision: 'approved',
      edited: Boolean(hit.edited),
      exitCode: hit.exitCode ?? null,
      timedOut: Boolean(hit.timedOut),
      stopped: Boolean(hit.stopped),
      durationMs: hit.durationMs,
      cwd: hit.cwd,
      ...(done ? {} : { unknown: true }),
    },
  };
}

// Which log rows a call's approval is written to, and the text it was asked with.
function approvalOf(call) {
  if (call?.name === 'run_terminal_command') return typeof call.input?.command === 'string' ? { kind: 'ai_command', text: call.input.command.trim() } : null;
  if (isAction(call?.name)) return validAction(call) ? { kind: 'ai_action', text: actionText(call) } : null;
  if (call?.name === 'dispatch_worker' && typeof call.input?.worker === 'string' && typeof call.input?.task === 'string') {
    return { kind: 'ai_worker', worker: call.input.worker.trim().toLowerCase(), text: call.input.task.trim() };
  }
  return null;
}

// A yes covers the text that came with it. A yes to an emptied box is not a
// yes to what was there before.
function notBlank(answer) {
  if (answer.decision !== 'approve' || typeof answer.command !== 'string') return { ...answer, command: undefined };
  const command = answer.command.trim();
  return command ? { ...answer, command } : { decision: 'deny', note: 'The text was empty.' };
}

// The previous document text, with this one passage replaced, is the document now.
// A missing passage, or new text that merely appears somewhere else, is not proof.
function editAlreadyLanded(doc, oldText, newText) {
  const history = Array.isArray(doc?.history) ? doc.history : [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const prior = history[i]?.text;
    if (typeof prior !== 'string') continue;
    const parts = prior.split(oldText);
    if (parts.length !== 2) continue;
    if (`${parts[0]}${newText}${parts[1]}` === doc.text) return true;
  }
  return false;
}

// A chat still owes a model turn: the last message is the owner's, a tool
// result, or an assistant turn that asked for a tool and never got one.
function unfinished(conv) {
  const last = conv.messages?.at(-1);
  if (!last) return false;
  if (last.role === 'user' || last.role === 'tool') return true;
  return last.role === 'assistant' && (last.stop === 'tool' || last.stop === 'pause');
}

// Stores a new version of the document, keeping the previous one for undo.
// Typing saves every second or two, so consecutive saves by the owner within
// a minute share one undo step.
function setDocument(conv, text, { by = 'model', coalesce = false } = {}) {
  const doc = conv.doc;
  if (text === doc.text) return;
  const now = Date.now();
  const recentTyping = coalesce && doc.lastBy === 'owner' && now - (doc.snapshotAt || 0) < 60_000;
  if (!recentTyping) {
    doc.history.push({ text: doc.text, version: doc.version, at: now });
    if (doc.history.length > DOC_HISTORY) doc.history.splice(0, doc.history.length - DOC_HISTORY);
    doc.snapshotAt = now;
  }
  doc.text = text;
  doc.version += 1;
  doc.savedAt = now;
  doc.lastBy = by;
}
