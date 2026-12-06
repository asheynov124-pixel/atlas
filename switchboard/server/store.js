// Small JSON-file store. One process owns the data directory, so an in-memory
// copy plus atomic, serialized writes is enough.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const ID_RE = /^[a-z0-9_]{6,40}$/;

export function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(9).toString('hex')}`;
}

export function isId(value) {
  return typeof value === 'string' && ID_RE.test(value);
}

export function dataDir() {
  return process.env.SWITCHBOARD_DATA || path.join(os.homedir(), '.switchboard');
}

export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];

const DEFAULT_SETTINGS = {
  instructions: '',
  defaultModel: null,
  claudeFallback: true,
  // The model and thinking level each kind of work starts with. A blank
  // model falls back to defaultModel; a blank effort leaves it to the model.
  // "helper" covers behind-the-scenes jobs done on the owner's behalf.
  defaults: {
    chat: { model: null, effort: null },
    compare: { model: null, effort: null },
    debate: { model: null, effort: null },
    cowrite: { model: null, effort: null },
    helper: { model: null, effort: null },
  },
  web: {
    enabled: true,
    allowLocal: false,
  },
  // Duet sessions can be briefed on what earlier ones concluded.
  duet: {
    recall: true,
  },
  terminal: {
    aiEnabled: true,
    cwd: '',
    shell: '',
    timeoutSec: 120,
  },
};

export class Store {
  constructor(dir = dataDir()) {
    this.dir = dir;
    this.queues = new Map();
    this.convCache = new Map();
    this.meta = new Map();
    fs.mkdirSync(path.join(dir, 'conversations'), { recursive: true, mode: 0o700 });
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // Not fatal: some filesystems (network mounts) refuse chmod.
    }
    this.config = this.#readSync('config.json', {});
    this.config.providers ||= [];
    this.config.sessions ||= {};
    // Saved prompts and personas: [{ id, kind: 'prompt' | 'persona', name, text }]
    this.config.library ||= [];
    // Which search service models use. The key stays here, out of the settings the browser reads.
    this.config.web ||= { engine: 'duckduckgo', apiKey: '', endpoint: '' };
    // What the owner pays per million tokens, keyed "connection id/model id": { input, output }
    this.config.prices ||= {};
    this.config.settings = mergeSettings(DEFAULT_SETTINGS, this.config.settings);
    this.#loadMeta();
  }

  #readSync(rel, fallback) {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dir, rel), 'utf8'));
    } catch (err) {
      if (err.code === 'ENOENT') return fallback;
      throw new Error(`Could not read ${rel}: ${err.message}`);
    }
  }

  #loadMeta() {
    const dir = path.join(this.dir, 'conversations');
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      try {
        const conv = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
        if (isId(conv.id)) this.meta.set(conv.id, metaOf(conv));
      } catch (err) {
        console.error(`[store] skipping unreadable conversation ${name}: ${err.message}`);
      }
    }
  }

  // Writes to one file are chained so a slow write can never be overtaken by
  // a later one and leave stale data on disk.
  write(rel, data) {
    const file = path.join(this.dir, rel);
    const text = typeof data === 'string' ? data : JSON.stringify(data, null, 1);
    const prev = this.queues.get(file) || Promise.resolve();
    const next = prev
      .catch(() => {})
      .then(async () => {
        const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        await fsp.writeFile(tmp, text, { mode: 0o600 });
        await fsp.rename(tmp, file);
      });
    this.queues.set(file, next);
    // Callers that await get the failure; callers that save in passing must
    // not bring the process down, so it is also logged here.
    next
      .catch((err) => console.error(`[store] could not write ${rel}: ${err.message}`))
      .finally(() => {
        if (this.queues.get(file) === next) this.queues.delete(file);
      });
    return next;
  }

  // Resolves once every write already under way has reached the disk.
  flush() {
    return Promise.allSettled([...this.queues.values()]);
  }

  saveConfig() {
    return this.write('config.json', this.config);
  }

  get settings() {
    return this.config.settings;
  }

  updateSettings(patch) {
    this.config.settings = mergeSettings(this.config.settings, patch);
    return this.saveConfig();
  }

  // ---- conversations ----

  listConversations() {
    return [...this.meta.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getConversation(id) {
    if (!isId(id) || !this.meta.has(id)) return null;
    if (this.convCache.has(id)) return this.convCache.get(id);
    const conv = JSON.parse(await fsp.readFile(this.#convPath(id), 'utf8'));
    this.convCache.set(id, conv);
    if (this.convCache.size > 200) {
      // Drop the oldest cached entry; it is re-read from disk on next use.
      const oldest = this.convCache.keys().next().value;
      if (oldest !== id && !this.pinned?.has(oldest)) this.convCache.delete(oldest);
    }
    return conv;
  }

  // Finds conversations whose title, messages or document contain every word
  // of the query. Newest first; each result carries a short excerpt.
  async searchConversations(query, limit = 40) {
    const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    if (!words.length) return [];
    const has = (text) => {
      const lower = text.toLowerCase();
      return words.every((w) => lower.includes(w));
    };
    const results = [];
    for (const meta of this.listConversations()) {
      let conv;
      try {
        conv = await this.getConversation(meta.id);
      } catch {
        continue; // an unreadable file is skipped, not fatal
      }
      if (!conv) continue;
      const texts = [];
      for (const m of conv.messages || []) if (typeof m.content === 'string' && m.content) texts.push(m.content);
      if (conv.doc?.text) texts.push(conv.doc.text);
      const hits = texts.filter(has);
      const inTitle = has(conv.title || '');
      // Words may also be spread across the title and several messages.
      if (!hits.length && !inTitle && !has([conv.title || '', ...texts].join('\n'))) continue;
      const source = hits[0] || texts.find((t) => t.toLowerCase().includes(words[0])) || '';
      results.push({ ...meta, matches: hits.length, snippet: excerpt(source, words[0]) });
      if (results.length >= limit) break;
    }
    return results;
  }

  createConversation(fields) {
    const now = Date.now();
    const conv = { id: newId('c'), title: '', createdAt: now, updatedAt: now, messages: [], ...fields };
    this.convCache.set(conv.id, conv);
    this.meta.set(conv.id, metaOf(conv));
    return conv;
  }

  saveConversation(conv, { touch = true } = {}) {
    if (touch) conv.updatedAt = Date.now();
    this.meta.set(conv.id, metaOf(conv));
    return this.write(path.join('conversations', `${conv.id}.json`), conv);
  }

  async deleteConversation(id) {
    if (!isId(id) || !this.meta.has(id)) return false;
    this.meta.delete(id);
    this.convCache.delete(id);
    await (this.queues.get(this.#convPath(id)) || Promise.resolve()).catch(() => {});
    await fsp.rm(this.#convPath(id), { force: true });
    await fsp.rm(path.join(this.dir, 'files', id), { recursive: true, force: true });
    return true;
  }

  // ---- files attached to messages: files/<conversation id>/<file id> ----

  async saveFile(convId, buffer) {
    const id = newId('f');
    const dir = path.join(this.dir, 'files', convId);
    await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
    await fsp.writeFile(path.join(dir, id), buffer, { mode: 0o600 });
    return id;
  }

  // Returns null when the file is gone, so an old conversation still opens.
  async readFile(convId, fileId) {
    if (!isId(convId) || !isId(fileId)) return null;
    try {
      return await fsp.readFile(path.join(this.dir, 'files', convId, fileId));
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }

  async copyFiles(fromConvId, toConvId) {
    try {
      await fsp.cp(path.join(this.dir, 'files', fromConvId), path.join(this.dir, 'files', toConvId), { recursive: true });
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }

  // Conversations with a run in flight must stay in memory.
  pin(id) {
    (this.pinned ||= new Set()).add(id);
  }

  unpin(id) {
    this.pinned?.delete(id);
  }

  #convPath(id) {
    return path.join(this.dir, 'conversations', `${id}.json`);
  }

  // ---- usage log (append-only): one line per model reply ----

  appendUsage(entry) {
    const line = JSON.stringify({ at: Date.now(), ...entry }) + '\n';
    return fsp.appendFile(path.join(this.dir, 'usage.jsonl'), line, { mode: 0o600 }).catch((err) => {
      console.error(`[usage] could not write: ${err.message}`);
    });
  }

  async readUsage(since = 0) {
    let text;
    try {
      text = await fsp.readFile(path.join(this.dir, 'usage.jsonl'), 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
    const out = [];
    for (const line of text.split('\n')) {
      if (!line) continue;
      try {
        const entry = JSON.parse(line);
        if (entry.at >= since) out.push(entry);
      } catch {
        // A torn last line (power cut mid-write) is skipped.
      }
    }
    return out;
  }

  // ---- audit log (append-only) ----

  appendAudit(entry) {
    const line = JSON.stringify({ at: Date.now(), ...entry }) + '\n';
    return fsp.appendFile(path.join(this.dir, 'audit.jsonl'), line, { mode: 0o600 }).catch((err) => {
      console.error(`[audit] could not write: ${err.message}`);
    });
  }

  async readAudit(limit = 200) {
    try {
      const text = await fsp.readFile(path.join(this.dir, 'audit.jsonl'), 'utf8');
      const lines = text.split('\n').filter(Boolean).slice(-limit);
      return lines
        .map((l) => {
          try {
            return JSON.parse(l);
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .reverse();
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }
}

// About 160 characters of text around the first place a word appears.
function excerpt(text, word) {
  if (!text) return '';
  // Markdown marks are noise in a one-line excerpt.
  const flat = text.replace(/[*_`#>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const at = Math.max(0, flat.toLowerCase().indexOf(word));
  const start = Math.max(0, at - 60);
  const end = Math.min(flat.length, at + 100);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

function metaOf(conv) {
  const meta = {
    id: conv.id,
    kind: conv.kind,
    title: conv.title || '',
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
  };
  if (conv.channelId) meta.channelId = conv.channelId;
  if (conv.kind === 'chat') return meta;
  // Enough for the Duet record to say what each session was, who took part,
  // how far it got and what came of it, without opening every file.
  const label = (ref) => (ref ? ref.label || ref.id : '');
  const s = conv.settings || {};
  meta.cast =
    conv.kind === 'debate'
      ? Object.values(s.speakers || {}).filter(Boolean).map((sp) => ({ name: sp.name, model: label(sp.model) }))
      : conv.kind === 'compare'
        ? Object.values(s.lanes || {}).map((lane) => ({ name: '', model: label(lane.model) }))
        : [{ name: '', model: label(s.model) }];
  meta.turns = (conv.messages || []).filter((m) => m.role === 'assistant' && m.content).length;
  meta.recipe = conv.recipe || '';
  meta.done = Boolean(conv.done);
  meta.outcome = conv.outcome ? { text: String(conv.outcome.text).slice(0, 1200), at: conv.outcome.at, by: conv.outcome.by || '' } : null;
  if (conv.kind === 'cowrite') meta.words = ((conv.doc?.text || '').match(/\S+/g) || []).length;
  return meta;
}

function mergeSettings(base, patch) {
  const out = structuredClone(base);
  if (!patch || typeof patch !== 'object') return out;
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in DEFAULT_SETTINGS)) continue;
    if (key === 'terminal') {
      if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
          if (k in DEFAULT_SETTINGS.terminal && typeof v === typeof DEFAULT_SETTINGS.terminal[k]) out.terminal[k] = v;
        }
        out.terminal.timeoutSec = Math.min(3600, Math.max(5, Math.round(out.terminal.timeoutSec) || 120));
      }
    } else if (key === 'web' || key === 'duet') {
      if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) {
          if (k in DEFAULT_SETTINGS[key] && typeof v === 'boolean') out[key][k] = v;
        }
      }
    } else if (key === 'defaults') {
      if (value && typeof value === 'object') {
        for (const [work, v] of Object.entries(value)) {
          if (!(work in DEFAULT_SETTINGS.defaults) || !v || typeof v !== 'object') continue;
          out.defaults[work] ||= { model: null, effort: null };
          if ('model' in v) out.defaults[work].model = v.model && typeof v.model === 'object' && v.model.providerId && v.model.id ? { providerId: String(v.model.providerId), id: String(v.model.id), label: String(v.model.label || v.model.id).slice(0, 120) } : null;
          if ('effort' in v) out.defaults[work].effort = EFFORT_LEVELS.includes(v.effort) ? v.effort : null;
        }
      }
    } else if (key === 'defaultModel') {
      out.defaultModel = value && typeof value === 'object' ? { providerId: String(value.providerId), id: String(value.id) } : null;
    } else if (typeof value === typeof DEFAULT_SETTINGS[key]) {
      out[key] = value;
    }
  }
  return out;
}
