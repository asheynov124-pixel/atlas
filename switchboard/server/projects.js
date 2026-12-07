// Projects: a named group of conversations with its own instructions and a
// knowledge folder. Files in the folder are kept as text; models consult
// them through tools (list, search, read) rather than having every file
// pushed into every message.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { newId, isId } from './store.js';

export const MAX_PROJECTS = 100;
export const MAX_PROJECT_FILES = 60;
const MAX_FILE_CHARS = 2_000_000;
const CHUNK = 1400;
const READ_SLICE = 24_000;

export class ProjectError extends Error {}

// ---------------------------------------------------------------- text from files

async function pdfText(buffer, name) {
  let pages;
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    ({ text: pages } = await extractText(pdf, { mergePages: false }));
  } catch {
    throw new ProjectError(`"${name}" could not be read as a PDF. It may be damaged or password-protected.`);
  }
  const text = pages.map((page, i) => `[page ${i + 1}]\n${String(page).trim()}`).join('\n\n');
  if (pages.every((page) => !String(page).trim())) {
    throw new ProjectError(`"${name}" has no text in it; it looks like scanned pages. Run it through text recognition (OCR) first, or attach it to a chat with a model that reads PDFs directly.`);
  }
  return { text, pages: pages.length };
}

// `file` is one entry from the engine's attachment check: { name, kind, buffer }.
export async function knowledgeFrom(file) {
  if (file.kind === 'image') throw new ProjectError(`"${file.name}" is a picture. The knowledge folder holds text and PDFs; attach pictures to a message instead.`);
  const { text, pages } = file.kind === 'pdf' ? await pdfText(file.buffer, file.name) : { text: file.buffer.toString('utf8') };
  if (text.length > MAX_FILE_CHARS) throw new ProjectError(`"${file.name}" holds more text than one file can (${MAX_FILE_CHARS.toLocaleString()} characters). Split it into parts.`);
  return { text, pages: pages || null };
}

// ---------------------------------------------------------------- storage

export class Projects {
  constructor(store) {
    this.store = store;
    this.store.config.projects ||= [];
    this.texts = new Map(); // file id -> text, loaded on demand
  }

  get all() {
    return this.store.config.projects;
  }

  get(id) {
    return this.all.find((p) => p.id === id) || null;
  }

  #path(projectId, fileId) {
    return path.join(this.store.dir, 'projects', projectId, `${fileId}.txt`);
  }

  create({ name, instructions, group }) {
    if (this.all.length >= MAX_PROJECTS) throw new ProjectError('That is the most channels this app keeps. Delete one first.');
    const project = { id: newId('j'), name: cleanName(name), group: cleanGroup(group), instructions: cleanInstructions(instructions), files: [], createdAt: Date.now() };
    this.all.push(project);
    return project;
  }

  update(project, { name, instructions, group }) {
    if (name !== undefined) project.name = cleanName(name);
    if (group !== undefined) project.group = cleanGroup(group);
    if (instructions !== undefined) project.instructions = cleanInstructions(instructions);
  }

  async addFile(project, file) {
    if (project.files.length >= MAX_PROJECT_FILES) throw new ProjectError(`A channel holds at most ${MAX_PROJECT_FILES} files.`);
    const { text, pages } = await knowledgeFrom(file);
    const id = newId('k');
    await fsp.mkdir(path.dirname(this.#path(project.id, id)), { recursive: true, mode: 0o700 });
    await fsp.writeFile(this.#path(project.id, id), text, { mode: 0o600 });
    // Two files may not share a name: models ask for files by name.
    let name = file.name;
    for (let n = 2; project.files.some((f) => f.name.toLowerCase() === name.toLowerCase()); n++) name = file.name.replace(/(\.[a-z0-9]{1,6})?$/i, ` (${n})$1`);
    const meta = { id, name, kind: file.kind, chars: text.length, pages, addedAt: Date.now() };
    project.files.push(meta);
    this.texts.set(id, text);
    return meta;
  }

  async removeFile(project, fileId) {
    const index = project.files.findIndex((f) => f.id === fileId);
    if (index < 0) return false;
    project.files.splice(index, 1);
    this.texts.delete(fileId);
    await fsp.rm(this.#path(project.id, fileId), { force: true });
    return true;
  }

  async remove(project) {
    this.store.config.projects = this.all.filter((p) => p !== project);
    for (const f of project.files) this.texts.delete(f.id);
    if (isId(project.id)) await fsp.rm(path.join(this.store.dir, 'projects', project.id), { recursive: true, force: true });
  }

  async text(project, file) {
    if (!this.texts.has(file.id)) {
      let text = '';
      try {
        text = await fsp.readFile(this.#path(project.id, file.id), 'utf8');
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
      this.texts.set(file.id, text);
    }
    return this.texts.get(file.id);
  }

  // ---- what the tools return ----

  list(project) {
    if (!project.files.length) return 'The knowledge folder is empty.';
    return project.files.map((f) => `- ${f.name} (${f.chars.toLocaleString()} characters${f.pages ? `, ${f.pages} pages` : ''})`).join('\n');
  }

  // Passages that contain the words asked for, best first. Plain word
  // matching: it finds what is written, not what is merely related.
  async search(project, query, limit = 6) {
    const words = [...new Set(String(query).toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])].filter((w) => !STOP.has(w));
    if (!words.length) return [];
    const hits = [];
    for (const file of project.files) {
      const text = await this.text(project, file);
      for (const chunk of chunks(text)) {
        const lower = chunk.text.toLowerCase();
        let score = 0;
        let found = 0;
        for (const w of words) {
          const count = lower.split(w).length - 1;
          if (count) {
            found += 1;
            score += 1 + Math.log(count);
          }
        }
        if (!found) continue;
        // A passage with every word beats one that repeats a single word.
        hits.push({ file: file.name, start: chunk.start, text: chunk.text, score: score + found * 3 + (found === words.length ? 5 : 0) });
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  async read(project, name, start = 0) {
    const wanted = String(name).trim().toLowerCase();
    const file = project.files.find((f) => f.name.toLowerCase() === wanted) || project.files.find((f) => f.name.toLowerCase().includes(wanted));
    if (!file) return null;
    const text = await this.text(project, file);
    const from = Math.min(Math.max(0, Math.round(Number(start)) || 0), text.length);
    return { file: file.name, start: from, text: text.slice(from, from + READ_SLICE), total: text.length, more: from + READ_SLICE < text.length };
  }
}

const STOP = new Set(['the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'what', 'which', 'how', 'does', 'did', 'has', 'have', 'not', 'but', 'you', 'your', 'about', 'into', 'its', 'of', 'to', 'in', 'is', 'it', 'on', 'at', 'as', 'by', 'an', 'or', 'be']);

// Splits text into passages of about CHUNK characters, breaking at blank
// lines where it can so a passage is not cut mid-thought.
function* chunks(text) {
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + CHUNK);
    if (end < text.length) {
      const para = text.lastIndexOf('\n\n', end);
      const line = text.lastIndexOf('\n', end);
      const stop = text.lastIndexOf('. ', end);
      if (para > start + CHUNK / 2) end = para;
      else if (line > start + CHUNK / 2) end = line;
      else if (stop > start + CHUNK / 2) end = stop + 1;
    }
    const piece = text.slice(start, end).trim();
    if (piece) yield { start, text: piece };
    start = end;
  }
}

function cleanName(name) {
  const text = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!text) throw new ProjectError('Give the channel a name.');
  return text;
}

function cleanGroup(group) {
  return String(group || '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

function cleanInstructions(text) {
  return String(text || '').slice(0, 20_000);
}

export function publicProject(project, conversations) {
  return { id: project.id, name: project.name, group: project.group || '', instructions: project.instructions, files: project.files, createdAt: project.createdAt, conversations };
}
