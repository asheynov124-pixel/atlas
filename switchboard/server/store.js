// Small JSON-file store. One process owns the data directory, so an in-memory
// copy plus atomic, serialized writes is enough.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { validTimeZone } from './spend.js';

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

const DEFAULT_SETTINGS = {
  instructions: '',
  defaultModel: null,
  claudeFallback: true,
  timezone: '',
  about: {
    name: '',
    preferences: '',
  },
  spend: {
    dailyUsd: 25,
  },
  schedule: {
    morningHour: 8,
    everyHours: 4,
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
    this.loading = new Map();
    this.meta = new Map();
    this.removed = new Set();
    fs.mkdirSync(path.join(dir, 'conversations'), { recursive: true, mode: 0o700 });
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // Not fatal: some filesystems (network mounts) refuse chmod.
    }
    this.config = this.#readConfig();
    this.config.providers ||= [];
    this.config.sessions ||= {};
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

  // The password, the saved keys and the settings are all in this one file,
  // so a damaged copy is replaced by its backup. It is never treated as
  // missing: that would start again with a new password and no keys.
  #readConfig() {
    const read = (rel, fallback) => {
      const config = this.#readSync(rel, fallback);
      if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error(`Could not read ${rel}: it does not hold settings`);
      return config;
    };
    try {
      return read('config.json', {});
    } catch (err) {
      let config;
      try {
        config = read('config.json.bak');
      } catch {
        throw err;
      }
      console.error(`[store] ${err.message}. Using the backup copy instead. Everyone has to sign in again.`);
      config.sessions = {};
      this.write('config.json', config);
      return config;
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
  #inTurn(file, job) {
    const prev = this.queues.get(file) || Promise.resolve();
    const next = prev.catch(() => {}).then(job);
    this.queues.set(file, next);
    // Callers that await get the failure; callers that save in passing must
    // not bring the process down, so it is also logged here.
    next
      .catch((err) => console.error(`[store] could not write ${path.relative(this.dir, file)}: ${err.message}`))
      .finally(() => {
        if (this.queues.get(file) === next) this.queues.delete(file);
      });
    return next;
  }

  write(rel, data) {
    const file = path.join(this.dir, rel);
    const text = typeof data === 'string' ? data : JSON.stringify(data, null, 1);
    return this.#inTurn(file, () => replaceFile(file, text));
  }

  // Resolves once every write has reached the disk, including any that is
  // queued while the earlier ones finish.
  async flush() {
    while (this.queues.size) await Promise.allSettled([...this.queues.values()]);
  }

  // The backup is written straight after the file, with the same contents, so
  // a removed key or an old password does not stay behind in it.
  saveConfig() {
    const file = path.join(this.dir, 'config.json');
    const text = JSON.stringify(this.config, null, 1);
    return this.#inTurn(file, async () => {
      await replaceFile(file, text);
      await replaceFile(`${file}.bak`, text).catch((err) => console.error(`[store] could not write config.json.bak: ${err.message}`));
    });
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

  // Everyone who asks for a conversation gets the same object. Two copies
  // would each be saved over the other.
  async getConversation(id) {
    if (!isId(id) || !this.meta.has(id)) return null;
    if (this.convCache.has(id)) return this.convCache.get(id);
    if (!this.loading.has(id)) this.loading.set(id, this.#loadConversation(id).finally(() => this.loading.delete(id)));
    return this.loading.get(id);
  }

  async #loadConversation(id) {
    const file = this.#convPath(id);
    // A save that is still on its way holds newer text than the disk does.
    await this.queues.get(file)?.catch(() => {});
    let conv;
    try {
      conv = JSON.parse(await fsp.readFile(file, 'utf8'));
    } catch (err) {
      if (!this.meta.has(id)) return null;
      throw err;
    }
    // Deleted while it was being read.
    if (!this.meta.has(id)) return null;
    this.convCache.set(id, conv);
    if (this.convCache.size > 200) {
      // Drop the oldest cached entry; it is re-read from disk on next use.
      const oldest = this.convCache.keys().next().value;
      if (oldest !== id && !this.pinned?.has(oldest)) this.convCache.delete(oldest);
    }
    return conv;
  }

  createConversation(fields) {
    const now = Date.now();
    const conv = { id: newId('c'), title: '', createdAt: now, updatedAt: now, messages: [], ...fields };
    this.convCache.set(conv.id, conv);
    this.meta.set(conv.id, metaOf(conv));
    return conv;
  }

  saveConversation(conv, { touch = true } = {}) {
    // A delete has to stay deleted. A run that finishes afterward still calls
    // this, and writing the file back would resurrect the conversation.
    if (this.removed.has(conv.id)) return Promise.resolve();
    if (touch) conv.updatedAt = Date.now();
    this.meta.set(conv.id, metaOf(conv));
    return this.write(path.join('conversations', `${conv.id}.json`), conv);
  }

  async deleteConversation(id) {
    if (!isId(id)) return false;
    const existed = this.meta.has(id);
    this.removed.add(id);
    this.meta.delete(id);
    this.convCache.delete(id);
    await (this.queues.get(this.#convPath(id)) || Promise.resolve()).catch(() => {});
    await fsp.rm(this.#convPath(id), { force: true });
    return existed;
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

  // ---- audit log (append-only) ----

  appendAudit(entry) {
    const file = path.join(this.dir, 'audit.jsonl');
    const line = JSON.stringify({ at: Date.now(), ...entry }) + '\n';
    // A log line that cannot be written is reported, and stops nothing else.
    return this.#inTurn(file, () => fsp.appendFile(file, line, { mode: 0o600 })).catch(() => {});
  }

  async readAudit(limit = 200) {
    try {
      await this.queues.get(path.join(this.dir, 'audit.jsonl'))?.catch(() => {});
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

// Puts new contents in place in one step. The contents reach the disk before
// the name does, so a power cut leaves the old file or the new one, whole.
async function replaceFile(file, text) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const handle = await fsp.open(tmp, 'w', 0o600);
  try {
    await handle.writeFile(text);
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fsp.rename(tmp, file);
}

function metaOf(conv) {
  const meta = {
    id: conv.id,
    kind: conv.kind,
    title: conv.title || '',
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
  };
  if (conv.projectId) meta.projectId = conv.projectId;
  if (conv.projectRole) meta.projectRole = conv.projectRole;
  if (conv.scheduler) meta.scheduler = true;
  if (conv.botId) meta.botId = conv.botId;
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
    } else if (key === 'defaultModel') {
      out.defaultModel = value && typeof value === 'object' ? { providerId: String(value.providerId), id: String(value.id) } : null;
    } else if (key === 'spend') {
      if (value && typeof value === 'object' && typeof value.dailyUsd === 'number' && Number.isFinite(value.dailyUsd)) {
        out.spend.dailyUsd = Math.min(10000, Math.max(0, Math.round(value.dailyUsd * 100) / 100));
      }
    } else if (key === 'schedule') {
      if (value && typeof value === 'object') {
        if (typeof value.morningHour === 'number' && Number.isFinite(value.morningHour)) {
          out.schedule.morningHour = Math.min(10, Math.max(5, Math.round(value.morningHour)));
        }
        if (typeof value.everyHours === 'number' && Number.isFinite(value.everyHours)) {
          out.schedule.everyHours = Math.min(12, Math.max(3, Math.round(value.everyHours)));
        }
      }
    } else if (key === 'timezone') {
      if (typeof value === 'string' && (value === '' || validTimeZone(value))) out.timezone = value;
    } else if (key === 'about') {
      if (value && typeof value === 'object') {
        if (typeof value.name === 'string') out.about.name = value.name.trim().slice(0, 80);
        if (typeof value.preferences === 'string') out.about.preferences = value.preferences.trim().slice(0, 400);
      }
    } else if (typeof value === typeof DEFAULT_SETTINGS[key]) {
      out[key] = value;
    }
  }
  return out;
}
