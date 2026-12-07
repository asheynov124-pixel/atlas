// Made: finished pieces of work a model hands over as files instead of
// pasting them into the conversation. They are text files kept on this
// computer, listed on the Make page, and downloaded like any other file.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { newId, isId } from './store.js';

const MAX_ITEMS = 500;
const MAX_CHARS = 1_500_000;
// What a model may hand over: things that are text all the way down.
const TYPES = {
  md: 'text/markdown', txt: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json', html: 'text/html', svg: 'image/svg+xml',
  xml: 'application/xml', yaml: 'text/yaml', yml: 'text/yaml', js: 'text/javascript', mjs: 'text/javascript', ts: 'text/plain', py: 'text/x-python', sh: 'text/x-shellscript',
  sql: 'text/plain', css: 'text/css', go: 'text/plain', rs: 'text/plain', java: 'text/plain', c: 'text/plain', cpp: 'text/plain', rb: 'text/plain', php: 'text/plain', swift: 'text/plain', kt: 'text/plain', toml: 'text/plain', ini: 'text/plain', tex: 'text/plain',
};

export class MadeError extends Error {}

export class Made {
  constructor(store) {
    this.store = store;
    this.store.config.made ||= [];
  }

  get all() {
    return this.store.config.made;
  }

  #path(id) {
    return path.join(this.store.dir, 'made', id);
  }

  async add({ name, content, description, conv, model }) {
    const clean = String(name || '').replace(/[\u0000-\u001f\\/<>:"|?*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    const ext = (clean.match(/\.([a-z0-9]{1,5})$/i) || [])[1]?.toLowerCase();
    if (!clean || !ext) throw new MadeError('Give the file a name with an extension, such as "plan.md" or "figures.csv".');
    if (!TYPES[ext]) throw new MadeError(`This app keeps text files only. ".${ext}" is not one it accepts; use one of: ${Object.keys(TYPES).join(', ')}.`);
    const text = typeof content === 'string' ? content : '';
    if (!text.trim()) throw new MadeError('The file has no content.');
    if (text.length > MAX_CHARS) throw new MadeError(`The file is too long (${text.length.toLocaleString()} characters; the most is ${MAX_CHARS.toLocaleString()}). Split it into parts.`);
    if (this.all.length >= MAX_ITEMS) throw new MadeError('The Make page is full. The owner needs to delete some files first.');
    const id = newId('f');
    await fsp.mkdir(path.join(this.store.dir, 'made'), { recursive: true, mode: 0o700 });
    await fsp.writeFile(this.#path(id), text, { mode: 0o600 });
    const item = {
      id,
      name: clean,
      ext,
      description: String(description || '').replace(/\s+/g, ' ').trim().slice(0, 240),
      chars: text.length,
      preview: text.slice(0, 700),
      convId: conv?.id || null,
      convKind: conv?.kind || null,
      channelId: conv?.channelId || null,
      model: model || '',
      at: Date.now(),
    };
    this.all.unshift(item);
    await this.store.saveConfig();
    return item;
  }

  // The opening of each file, for the thumbnails on the Make page. Files
  // made before thumbnails existed get theirs the first time they are listed.
  async listed() {
    let changed = false;
    for (const item of this.all) {
      if (typeof item.preview === 'string') continue;
      item.preview = ((await this.read(item)) || '').slice(0, 700);
      changed = true;
    }
    if (changed) await this.store.saveConfig();
    return this.all;
  }

  get(id) {
    return this.all.find((x) => x.id === id) || null;
  }

  type(item) {
    return TYPES[item.ext] || 'text/plain';
  }

  async read(item) {
    if (!isId(item.id)) return null;
    try {
      return await fsp.readFile(this.#path(item.id), 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }

  async remove(item) {
    this.store.config.made = this.all.filter((x) => x !== item);
    if (isId(item.id)) await fsp.rm(this.#path(item.id), { force: true });
    await this.store.saveConfig();
  }
}
