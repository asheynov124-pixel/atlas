// Projects live on the conversation store. A project is one coordinator chat,
// standing instructions, a memory every thread reads and updates, and a
// library of files. Threads are ordinary conversations: they run side by side
// and report back into the coordinator. Nothing here starts a cloud agent or
// a virtual machine. The work stays on the computer Switchboard already runs on.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { newId, isId } from './store.js';
import { HttpError, resolveHomeVoice } from './engine.js';

const STATUSES = ['finished', 'running', 'waiting'];
const MAX_TITLE = 120;
const MAX_INSTRUCTIONS = 20_000;
const MAX_MEMORY = 80_000;
const MAX_SUMMARY = 4_000;
const MAX_WAITING = 1_000;
const MAX_BRIEF = 20_000;
const MAX_FILE = 400_000;
const MAX_FILES = 200;
const MAX_THREADS = 40;
const MAX_INBOX = 40;

const UPDATE_MEMORY = {
  name: 'update_project_memory',
  description:
    'Replace this project\'s shared memory with the complete text every thread should know from now on. Keep anything that is still true, and drop what the work has superseded. If another thread changed the memory after you last saw it, nothing is replaced and you are shown the newer text to merge into. The next message in every thread is shown the new memory.',
  input_schema: {
    type: 'object',
    properties: {
      memory: { type: 'string', description: 'The full memory after this update. Send an empty string to clear it.' },
    },
    required: ['memory'],
    additionalProperties: false,
  },
};

const READ_LIBRARY = {
  name: 'read_library_file',
  description: 'Read one text file from this project\'s library. Pass the file name as listed in the project context.',
  input_schema: {
    type: 'object',
    properties: { name: { type: 'string', description: 'The file name.' } },
    required: ['name'],
    additionalProperties: false,
  },
};

const SAVE_LIBRARY = {
  name: 'save_to_library',
  description:
    'Save a text file into this project\'s library, on this computer. Use kind "artifact" for something this thread produced, and "file" for source material. Other threads see the name and can read the file.',
  input_schema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'A short file name, such as notes.md.' },
      content: { type: 'string', description: 'The full text of the file.' },
      kind: { type: 'string', description: 'Either "file" or "artifact".' },
    },
    required: ['name', 'content'],
    additionalProperties: false,
  },
};

const REPORT = {
  name: 'report_to_coordinator',
  description:
    'Tell the project coordinator where this thread stands. status is "finished" when the work is done, "running" when it is still going, or "waiting" when the owner has to decide something before it can continue. The summary is posted into the coordinator conversation. waiting_on says what he needs to decide, and is required when status is "waiting". This thread runs on his computer. Do not start a cloud agent or a virtual machine.',
  input_schema: {
    type: 'object',
    properties: {
      status: { type: 'string', description: 'One of finished, running, waiting.' },
      summary: { type: 'string', description: 'What the coordinator should know, in a few sentences.' },
      waiting_on: { type: 'string', description: 'What the owner needs to decide. Required when status is waiting.' },
    },
    required: ['status', 'summary'],
    additionalProperties: false,
  },
};

const START_THREAD = {
  name: 'start_thread',
  description:
    'Open a thread for one piece of this project\'s work. The thread shares the instructions and the memory, runs beside any other thread on this computer, and reports back into this conversation. Pass a title and the brief it should start from. The brief is sent as the thread\'s first message, so it begins immediately. Do not use this to start a cloud agent or a virtual machine.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'A short name for the thread.' },
      brief: { type: 'string', description: 'What the thread should do. This is sent as its first message.' },
    },
    required: ['title', 'brief'],
    additionalProperties: false,
  },
};

export class ProjectStore {
  constructor(store) {
    this.store = store;
    this.engine = null;
    this.runs = null;
    this.cache = new Map();
    this.removed = new Set();
    fs.mkdirSync(path.join(store.dir, 'projects'), { recursive: true, mode: 0o700 });
    fs.mkdirSync(path.join(store.dir, 'library'), { recursive: true, mode: 0o700 });
    this.#load();
  }

  attach({ engine, runs }) {
    this.engine = engine;
    this.runs = runs;
  }

  #load() {
    const dir = path.join(this.store.dir, 'projects');
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      try {
        const project = normalize(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
        if (isId(project.id)) this.cache.set(project.id, project);
      } catch (err) {
        console.error(`[projects] skipping unreadable project ${name}: ${err.message}`);
      }
    }
  }

  list() {
    return [...this.cache.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((project) => ({
        id: project.id,
        title: project.title,
        updatedAt: project.updatedAt,
        createdAt: project.createdAt,
        coordinatorId: project.coordinatorId,
        threadCount: project.threads.length,
        libraryCount: project.library.length,
      }));
  }

  get(id) {
    return this.cache.get(id) || null;
  }

  // A delete from a scheduled check names one library file. More than one
  // match, or none, means nothing is deleted.
  findLibraryFiles(name) {
    const want = String(name || '').trim();
    if (!want) return [];
    const lower = want.toLowerCase();
    const hits = [];
    for (const project of this.cache.values()) {
      for (const file of project.library || []) {
        if (file.id === want || file.name.toLowerCase() === lower) hits.push({ project, file });
      }
    }
    return hits;
  }

  linkFor(conv) {
    if (!conv?.projectId) return null;
    const project = this.cache.get(conv.projectId);
    if (!project) return null;
    return { id: project.id, title: project.title, role: conv.projectRole || null };
  }

  save(project) {
    if (this.removed.has(project.id)) return Promise.resolve();
    project.updatedAt = Date.now();
    this.cache.set(project.id, project);
    return this.store.write(this.#jsonRel(project.id), project);
  }

  async create({ title, instructions } = {}) {
    if (!this.engine) throw new HttpError(500, 'Projects are not ready yet.');
    const model = await resolveHomeVoice(this.store);
    const now = Date.now();
    const project = normalize({
      id: newId('j'),
      title: cleanTitle(title, { required: false }),
      instructions: cleanLong(instructions, MAX_INSTRUCTIONS, 'Those instructions are too long.'),
      memory: '',
      revision: 1,
      memoryRevision: 1,
      coordinatorId: null,
      threads: [],
      library: [],
      inbox: [],
      createdAt: now,
      updatedAt: now,
    });
    this.cache.set(project.id, project);
    const conv = this.engine.createConversation('chat', { model, terminal: false });
    conv.projectId = project.id;
    conv.projectRole = 'coordinator';
    conv.title = project.title || 'Coordinator';
    project.coordinatorId = conv.id;
    await this.store.saveConversation(conv, { touch: false });
    await this.save(project);
    return project;
  }

  async update(project, patch) {
    if (!patch || typeof patch !== 'object') return project;
    let content = false;
    // Checked and replaced with nothing awaited in between, so two writers
    // that started from the same memory cannot both succeed.
    if (typeof patch.memory === 'string') {
      const memory = cleanLong(patch.memory, MAX_MEMORY, 'That memory is too long.');
      if (memory !== project.memory) {
        if (patch.memoryRevision !== undefined && patch.memoryRevision !== project.memoryRevision) {
          throw new HttpError(409, 'The memory changed after this page loaded it. Nothing was replaced.');
        }
        project.memory = memory;
        project.memoryRevision += 1;
        content = true;
      }
    }
    if (typeof patch.title === 'string') {
      const title = cleanTitle(patch.title, { required: true });
      if (title !== project.title) {
        const previous = project.title;
        project.title = title;
        content = true;
        const coord = await this.store.getConversation(project.coordinatorId);
        if (coord && (!coord.title || coord.title === 'Coordinator' || coord.title === previous)) {
          coord.title = title;
          await this.store.saveConversation(coord, { touch: false });
        }
      }
    }
    if (typeof patch.instructions === 'string') {
      project.instructions = cleanLong(patch.instructions, MAX_INSTRUCTIONS, 'Those instructions are too long.');
      content = true;
    }
    if (content) project.revision += 1;
    await this.save(project);
    return project;
  }

  async delete(project) {
    this.removed.add(project.id);
    this.cache.delete(project.id);
    const ids = [project.coordinatorId, ...project.threads.map((thread) => thread.id)];
    for (const id of ids) {
      if (!id) continue;
      this.runs?.activeFor?.(id)?.stop();
      await this.store.deleteConversation(id);
    }
    await this.#settle(this.#jsonRel(project.id));
    await fsp.rm(path.join(this.store.dir, 'projects', `${project.id}.json`), { force: true });
    await fsp.rm(path.join(this.store.dir, 'library', project.id), { recursive: true, force: true });
    this.cache.delete(project.id);
  }

  // Deleting the coordinator would leave the project with nowhere to report.
  // A thread delete just takes that thread off the project.
  async onConversationDeleted(conv) {
    if (!conv?.projectId) return;
    const project = this.cache.get(conv.projectId);
    if (!project) return;
    if (conv.projectRole === 'coordinator' || conv.id === project.coordinatorId) {
      throw new HttpError(409, 'This is the project coordinator. Delete the project to remove it.');
    }
    project.threads = project.threads.filter((thread) => thread.id !== conv.id);
    await this.save(project);
  }

  async addThread(project, { title, brief } = {}) {
    if (!this.engine) throw new HttpError(500, 'Projects are not ready yet.');
    if (project.threads.length >= MAX_THREADS) throw new HttpError(400, 'This project has as many threads as it can hold. Finish or delete one first.');
    const coord = await this.store.getConversation(project.coordinatorId);
    if (!coord?.settings?.model) throw new HttpError(409, 'This project has no coordinator conversation.');
    const named = typeof title === 'string' ? cleanTitle(title, { required: false }) : '';
    const opening = typeof brief === 'string' ? brief.trim() : '';
    if (opening.length > MAX_BRIEF) throw new HttpError(400, 'That brief is too long to start a thread with.');
    if (this.removed.has(project.id)) throw new HttpError(409, 'That project no longer exists.');
    const conv = this.engine.createConversation('chat', {
      model: coord.settings.model,
      terminal: false,
    });
    conv.projectId = project.id;
    conv.projectRole = 'thread';
    if (named) conv.title = named;
    const entry = {
      id: conv.id,
      status: 'running',
      summary: opening ? opening.split('\n').find((line) => line.trim()).trim().slice(0, 200) : '',
      waitingOn: '',
      updatedAt: Date.now(),
    };
    project.threads.push(entry);
    await this.store.saveConversation(conv, { touch: false });
    if (this.removed.has(project.id)) {
      await this.store.deleteConversation(conv.id);
      throw new HttpError(409, 'That project no longer exists.');
    }
    await this.save(project);
    let runId = null;
    if (opening) {
      const run = await this.engine.send(conv, { text: opening });
      runId = run.id;
    }
    return { conversation: conv, runId, entry };
  }

  // A new message means the thread is working again, until it reports otherwise.
  async noteActivity(conv) {
    if (conv?.projectRole !== 'thread' || !conv.projectId) return;
    const project = this.cache.get(conv.projectId);
    const entry = project?.threads.find((thread) => thread.id === conv.id);
    if (!entry || entry.status === 'running') return;
    entry.status = 'running';
    entry.waitingOn = '';
    entry.updatedAt = Date.now();
    await this.save(project);
  }

  async setThreadStatus(project, threadId, { status, summary, waitingOn } = {}) {
    const entry = project.threads.find((thread) => thread.id === threadId);
    if (!entry) throw new HttpError(404, 'That thread is not in this project.');
    if (!STATUSES.includes(status)) throw new HttpError(400, 'A thread is finished, still running, or waiting on you.');
    entry.status = status;
    if (typeof summary === 'string') entry.summary = summary.trim().slice(0, MAX_SUMMARY);
    entry.waitingOn = status === 'waiting' ? String(waitingOn ?? entry.waitingOn ?? '').trim().slice(0, MAX_WAITING) : '';
    entry.updatedAt = Date.now();
    await this.save(project);
    return entry;
  }

  async addFile(project, { name, text, kind, sourceThreadId } = {}) {
    if (project.library.length >= MAX_FILES) throw new HttpError(400, 'This library is full. Remove a file first.');
    const body = typeof text === 'string' ? text : '';
    if (!body.trim()) throw new HttpError(400, 'That file is empty.');
    if (body.length > MAX_FILE) throw new HttpError(400, 'That file is too long for the library.');
    const file = {
      id: newId('f'),
      name: cleanName(name),
      kind: kind === 'artifact' ? 'artifact' : 'file',
      bytes: Buffer.byteLength(body),
      addedAt: Date.now(),
      sourceThreadId: sourceThreadId || null,
    };
    await fsp.mkdir(path.join(this.store.dir, 'library', project.id), { recursive: true, mode: 0o700 });
    await this.store.write(this.#fileRel(project.id, file.id), body);
    project.library.push(file);
    project.revision += 1;
    await this.save(project);
    return file;
  }

  async readFile(project, fileId) {
    const file = project.library.find((item) => item.id === fileId);
    if (!file) return null;
    try {
      const text = await fsp.readFile(path.join(this.store.dir, this.#fileRel(project.id, file.id)), 'utf8');
      return { file: publicFile(file), text };
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }

  async deleteFile(project, fileId) {
    const index = project.library.findIndex((item) => item.id === fileId);
    if (index < 0) return false;
    const [file] = project.library.splice(index, 1);
    await this.#settle(this.#fileRel(project.id, file.id));
    await fsp.rm(path.join(this.store.dir, this.#fileRel(project.id, file.id)), { force: true });
    project.revision += 1;
    await this.save(project);
    return true;
  }

  async view(id) {
    const project = this.cache.get(id);
    if (!project) return null;
    const threads = [];
    for (const entry of project.threads) {
      const conv = await this.store.getConversation(entry.id);
      if (!conv) continue;
      const live = liveState(entry, this.runs);
      threads.push({
        id: entry.id,
        title: conv.title || 'New thread',
        kind: conv.kind,
        status: live.status,
        summary: entry.summary || '',
        waitingOn: live.waitingOn,
        updatedAt: entry.updatedAt,
        busy: live.busy,
      });
    }
    const overview = { finished: [], running: [], waiting: [] };
    for (const thread of threads) (overview[thread.status] || overview.running).push(thread);
    for (const list of Object.values(overview)) list.sort((a, b) => b.updatedAt - a.updatedAt);
    return {
      project: {
        id: project.id,
        title: project.title,
        instructions: project.instructions,
        memory: project.memory,
        revision: project.revision,
        memoryRevision: project.memoryRevision,
        coordinatorId: project.coordinatorId,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
        library: project.library.map(publicFile),
      },
      overview,
      coordinatorBusy: Boolean(this.runs?.activeFor?.(project.coordinatorId)),
    };
  }

  // ---- what a thread is told, and what it can do ----
  // The system note is fixed for the life of the conversation. The memory,
  // instructions, and library names travel in the user message, and only when
  // they have changed, so a signed reasoning thread is not rewritten.

  systemNote(conv) {
    if (!conv?.projectId) return '';
    const shared =
      '\n\nThis conversation is part of a project on this computer. Standing instructions, the shared memory, and the library\'s file names are inserted in the conversation, inside <project_instructions>, <project_memory>, and <project_library> tags, whenever they have changed. Every thread reads that same memory. When the work changes what later threads should know, call update_project_memory with the complete memory, keeping whatever is still true. Call read_library_file to open a file, and save_to_library to add one. ';
    if (conv.projectRole === 'coordinator') {
      return `${shared}You are the coordinator. Answer here. When a piece of work should run on its own, call start_thread. Threads run beside each other on this computer and report back into this conversation. Do not start a cloud agent or a virtual machine.`;
    }
    return `${shared}You are one thread of this project. When the work is finished, still going, or waiting on the owner to decide something, call report_to_coordinator. Do not start a cloud agent or a virtual machine.`;
  }

  toolsFor(conv) {
    if (!conv?.projectId || !this.cache.has(conv.projectId)) return [];
    const tools = [UPDATE_MEMORY, READ_LIBRARY, SAVE_LIBRARY];
    if (conv.projectRole === 'thread') tools.push(REPORT);
    if (conv.projectRole === 'coordinator') tools.push(START_THREAD);
    return tools;
  }

  handles(name) {
    return name === 'update_project_memory' || name === 'read_library_file' || name === 'save_to_library' || name === 'report_to_coordinator' || name === 'start_thread';
  }

  // A restarted turn must not repeat a project change that is already on disk.
  // The tool result itself may never have been stored.
  async alreadyLanded(conv, call) {
    const project = conv?.projectId ? this.cache.get(conv.projectId) : null;
    if (!project || !call?.name) return null;
    const base = { callId: call.id, name: call.name, isError: false };
    if (call.name === 'update_project_memory') {
      if (typeof call.input?.memory !== 'string' || call.input.memory.length > MAX_MEMORY) return null;
      if (project.memory !== call.input.memory) return null;
      conv.memorySeen = project.memoryRevision;
      return { ...base, output: 'Memory updated. Every thread will see this version.' };
    }
    if (call.name === 'save_to_library') {
      const text = typeof call.input?.content === 'string' ? call.input.content : '';
      if (!text.trim()) return null;
      const name = cleanName(call.input?.name);
      const file = [...project.library].reverse().find((item) => item.name === name && item.sourceThreadId === conv.id);
      if (!file) return null;
      const found = await this.readFile(project, file.id);
      if (found?.text !== text) return null;
      return { ...base, output: `Saved "${file.name}" to the project library.` };
    }
    if (call.name === 'start_thread') {
      const title = typeof call.input?.title === 'string' ? cleanTitle(call.input.title, { required: false }) : '';
      const brief = typeof call.input?.brief === 'string' ? call.input.brief.trim() : '';
      if (!title || !brief) return null;
      for (const entry of project.threads) {
        if (entry.id === conv.id) continue;
        const thread = await this.store.getConversation(entry.id);
        if (!thread || thread.title !== title) continue;
        if (thread.messages.some((message) => message.role === 'user' && message.content === brief)) {
          return { ...base, output: `Thread "${thread.title}" is running. It shares this project's instructions and memory, and it will report back here.` };
        }
      }
    }
    if (call.name === 'report_to_coordinator') {
      if (conv.projectRole !== 'thread') return null;
      const status = call.input?.status;
      if (!STATUSES.includes(status)) return null;
      const summary = typeof call.input?.summary === 'string' ? call.input.summary.trim() : '';
      if (!summary) return null;
      const waitingOn = typeof call.input?.waiting_on === 'string' ? call.input.waiting_on.trim() : '';
      if (status === 'waiting' && !waitingOn) return null;
      const text = reportBody({
        threadTitle: conv.title || 'Thread',
        status,
        summary: summary.slice(0, MAX_SUMMARY),
        waitingOn: waitingOn.slice(0, MAX_WAITING),
      });
      const same = (item) => item?.report?.threadId === conv.id && item.report.status === status && (item.text === text || item.content === text);
      if (project.inbox.some(same)) {
        return { ...base, output: 'Reported. The coordinator is mid-reply, so this will appear there when that reply finishes.' };
      }
      const coord = await this.store.getConversation(project.coordinatorId);
      if (coord?.messages?.some(same)) return { ...base, output: `Reported to the coordinator as ${status}.` };
    }
    return null;
  }

  // Called when a user message is stored. Returns text to prepend once per
  // change, and records that this conversation has seen that revision. The
  // memory has its own number: filing a reply moves the revision on for the
  // thread that wrote it, and must not hide a memory it was never shown.
  preface(conv) {
    if (!conv?.projectId) return '';
    const project = this.cache.get(conv.projectId);
    if (!project || (conv.projectSeen === project.revision && memorySeen(conv, project) === project.memoryRevision)) return '';
    conv.projectSeen = project.revision;
    conv.memorySeen = project.memoryRevision;
    const files = project.library.map((file) => `- ${file.name} (${file.kind}, id ${file.id})`).join('\n');
    return [
      '[Project context shared by every thread. Current as of this message.]',
      `Project: ${project.title || 'Untitled'}`,
      `<project_instructions>\n${project.instructions.trim() || '(none)'}\n</project_instructions>`,
      `<project_memory>\n${project.memory.trim() || '(empty)'}\n</project_memory>`,
      `<project_library>\n${files || '(empty)'}\n</project_library>`,
    ].join('\n');
  }

  async runTool(conv, _run, call) {
    const base = { callId: call.id, name: call.name };
    const project = conv.projectId ? this.cache.get(conv.projectId) : null;
    if (!project) return { ...base, output: 'This conversation is not part of a project.', isError: true };
    if (call.invalid) return { ...base, output: 'That action was not valid JSON.', isError: true };
    try {
      if (call.name === 'update_project_memory') {
        if (typeof call.input?.memory !== 'string') return { ...base, output: 'Send an object with a "memory" string.', isError: true };
        // The whole text is replaced, so it has to start from the latest one.
        if (call.input.memory !== project.memory && memorySeen(conv, project) !== project.memoryRevision) {
          conv.memorySeen = project.memoryRevision;
          return {
            ...base,
            output: `Not updated. The memory changed after you last saw it. This is the memory now:\n<project_memory>\n${project.memory.trim() || '(empty)'}\n</project_memory>\nMerge your change into it and send the complete text again.`,
            isError: true,
          };
        }
        const saving = this.update(project, { memory: call.input.memory });
        conv.memorySeen = project.memoryRevision;
        await saving;
        return { ...base, output: 'Memory updated. Every thread will see this version.', isError: false };
      }
      if (call.name === 'read_library_file') {
        const name = typeof call.input?.name === 'string' ? call.input.name.trim() : '';
        if (!name) return { ...base, output: 'Send an object with a "name" string.', isError: true };
        const file = [...project.library].reverse().find((item) => item.name === name);
        if (!file) return { ...base, output: `No library file is named "${name}".`, isError: true };
        const found = await this.readFile(project, file.id);
        if (!found) return { ...base, output: 'That file is no longer on disk.', isError: true };
        return { ...base, output: found.text, isError: false };
      }
      if (call.name === 'save_to_library') {
        const file = await this.addFile(project, {
          name: call.input?.name,
          text: call.input?.content,
          kind: call.input?.kind,
          sourceThreadId: conv.id,
        });
        return { ...base, output: `Saved "${file.name}" to the project library.`, isError: false };
      }
      if (call.name === 'report_to_coordinator') {
        if (conv.projectRole !== 'thread') return { ...base, output: 'The coordinator does not report to itself. Threads report here.', isError: true };
        const status = call.input?.status;
        if (!STATUSES.includes(status)) return { ...base, output: 'status must be "finished", "running", or "waiting".', isError: true };
        const summary = typeof call.input?.summary === 'string' ? call.input.summary.trim() : '';
        if (!summary) return { ...base, output: 'Send a short summary of where the work stands.', isError: true };
        const waitingOn = typeof call.input?.waiting_on === 'string' ? call.input.waiting_on.trim() : '';
        if (status === 'waiting' && !waitingOn) return { ...base, output: 'When status is "waiting", say what the owner needs to decide in waiting_on.', isError: true };
        await this.#report(project, conv, { status, summary: summary.slice(0, MAX_SUMMARY), waitingOn: waitingOn.slice(0, MAX_WAITING) });
        const queued = Boolean(this.runs?.activeFor?.(project.coordinatorId));
        return {
          ...base,
          output: queued
            ? 'Reported. The coordinator is mid-reply, so this will appear there when that reply finishes.'
            : `Reported to the coordinator as ${status}.`,
          isError: false,
        };
      }
      if (call.name === 'start_thread') {
        if (conv.projectRole !== 'coordinator') return { ...base, output: 'Only the coordinator starts threads. Report your status instead.', isError: true };
        const title = typeof call.input?.title === 'string' ? call.input.title : '';
        const brief = typeof call.input?.brief === 'string' ? call.input.brief.trim() : '';
        if (!title.trim() || !brief) return { ...base, output: 'Send a title and a brief so the thread knows what to do.', isError: true };
        const started = await this.addThread(project, { title, brief });
        return { ...base, output: `Thread "${started.conversation.title}" is running. It shares this project's instructions and memory, and it will report back here.`, isError: false };
      }
    } catch (err) {
      return { ...base, output: err.message || 'That project action failed.', isError: true };
    }
    return { ...base, output: `There is no tool named "${call.name}" in this project.`, isError: true };
  }

  // Reports that arrive while the coordinator is replying wait, then land in
  // the transcript before the next thing the owner sees.
  async flushInbox(conv, { exceptRun = null } = {}) {
    if (!conv?.projectId || conv.projectRole !== 'coordinator') return;
    const project = this.cache.get(conv.projectId);
    if (!project?.inbox?.length) return;
    const active = this.runs?.activeFor?.(conv.id);
    if (active && active !== exceptRun) return;
    for (const item of project.inbox) this.#appendReport(conv, item);
    project.inbox = [];
    // The transcript has to reach disk before the project file forgets the
    // inbox. A cache miss in between would otherwise reload a copy without
    // the report, and the next save would wipe it.
    await this.store.saveConversation(conv);
    await this.save(project);
  }

  async #report(project, conv, { status, summary, waitingOn }) {
    const entry = project.threads.find((thread) => thread.id === conv.id);
    if (!entry) throw new HttpError(409, 'This thread is no longer in the project.');
    entry.status = status;
    entry.summary = summary;
    entry.waitingOn = status === 'waiting' ? waitingOn : '';
    entry.updatedAt = Date.now();
    const item = {
      id: newId('m'),
      text: reportBody({ threadTitle: conv.title || 'Thread', status, summary, waitingOn }),
      report: { threadId: conv.id, threadTitle: conv.title || 'Thread', status },
      at: Date.now(),
    };
    const coord = await this.store.getConversation(project.coordinatorId);
    if (!coord) {
      await this.save(project);
      return;
    }
    if (this.runs?.activeFor?.(coord.id)) {
      project.inbox.push(item);
      if (project.inbox.length > MAX_INBOX) project.inbox.splice(0, project.inbox.length - MAX_INBOX);
      await this.save(project);
      return;
    }
    this.#appendReport(coord, item);
    await this.store.saveConversation(coord);
    await this.save(project);
  }

  #appendReport(conv, item) {
    if (conv.messages.some((message) => message.id === item.id)) return;
    conv.messages.push({ id: item.id, role: 'user', content: item.text, report: item.report, at: item.at });
  }

  #jsonRel(id) {
    return path.join('projects', `${id}.json`);
  }

  #fileRel(projectId, fileId) {
    return path.join('library', projectId, fileId);
  }

  async #settle(rel) {
    const file = path.join(this.store.dir, rel);
    await (this.store.queues.get(file) || Promise.resolve()).catch(() => {});
  }
}

function normalize(project) {
  project.instructions = typeof project.instructions === 'string' ? project.instructions : '';
  project.memory = typeof project.memory === 'string' ? project.memory : '';
  project.title = typeof project.title === 'string' ? project.title : '';
  project.revision = Number(project.revision) || 1;
  project.memoryRevision = Number(project.memoryRevision) || 1;
  project.threads = Array.isArray(project.threads) ? project.threads : [];
  project.library = Array.isArray(project.library) ? project.library : [];
  project.inbox = Array.isArray(project.inbox) ? project.inbox : [];
  return project;
}

// A conversation saved before the memory had its own number has seen the
// current one if it has seen the project's current revision.
function memorySeen(conv, project) {
  if (Number.isInteger(conv.memorySeen)) return conv.memorySeen;
  return conv.projectSeen === project.revision ? project.memoryRevision : 0;
}

function publicFile(file) {
  return { id: file.id, name: file.name, kind: file.kind, bytes: file.bytes, addedAt: file.addedAt, sourceThreadId: file.sourceThreadId || null };
}

function liveState(entry, runs) {
  const busy = Boolean(runs?.activeFor?.(entry.id));
  if (approvalPending(runs, entry.id)) {
    return { status: 'waiting', busy, waitingOn: entry.waitingOn || 'A command is waiting for your approval.' };
  }
  if (busy) return { status: 'running', busy, waitingOn: '' };
  const status = STATUSES.includes(entry.status) ? entry.status : 'running';
  return { status, busy: false, waitingOn: status === 'waiting' ? entry.waitingOn || '' : '' };
}

function approvalPending(runs, convId) {
  if (!runs?.approvals) return false;
  for (const pending of runs.approvals.values()) {
    if (pending.run?.convId === convId && !pending.run.done) return true;
  }
  return false;
}

function reportBody({ threadTitle, status, summary, waitingOn }) {
  const label = { finished: 'Finished', running: 'Still running', waiting: 'Waiting on you' }[status] || status;
  const lines = [`${threadTitle} · ${label}`];
  if (summary) lines.push(summary);
  if (status === 'waiting' && waitingOn) lines.push(`Waiting on you: ${waitingOn}`);
  return lines.join('\n');
}

function cleanTitle(value, { required }) {
  const title = String(value || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
  if (required && !title) throw new HttpError(400, 'Give the project a name.');
  return title;
}

function cleanLong(value, max, message) {
  const text = typeof value === 'string' ? value : '';
  if (text.length > max) throw new HttpError(400, message);
  return text;
}

function cleanName(name) {
  const base = String(name || '')
    .replace(/[/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TITLE);
  return base || 'note.txt';
}
