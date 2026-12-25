// A conversation transcript: renders stored messages, follows a reply as it
// streams in, and shows the cards for actions a model asks to take.
import { h, fill, renderMarkdown, copyText, duration, autosize, isCoarse, fail, toast, showHidden, withoutHidden } from './util.js';
import { get, post, followRun } from './api.js';

const SHOWN_OUTPUT_LIMIT = 120_000;

export class Thread {
  constructor({ lane = null, speakers = null, placeholder = null, onOpenArtifact = null } = {}) {
    this.lane = lane;
    this.speakers = speakers;
    this.onOpenArtifact = onOpenArtifact;
    this.items = new Map(); // message id -> { el, live? }
    this.cards = new Map(); // tool call id -> card
    this.stick = true;
    this.placeholder = placeholder;
    this.inner = h('div', { class: 'thread-inner' });
    this.el = h('div', { class: 'thread' }, this.inner);
    this.el.addEventListener('scroll', () => {
      this.stick = this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight < 80;
    });
  }

  setMessages(messages, { running = false } = {}) {
    this.inner.replaceChildren();
    this.items.clear();
    this.cards.clear();
    for (const m of messages) this.#add(m);
    if (!running) for (const card of this.cards.values()) card.settleIfOpen();
    this.#placeholder();
    this.stick = true;
    this.#scroll();
    // On first load the transcript is not on the page yet, so it has no
    // height to scroll; go to the latest message once it is.
    requestAnimationFrame(() => this.#scroll());
  }

  #placeholder() {
    if (!this.placeholder) return;
    if (this.items.size === 0 && !this.placeholder.isConnected) this.inner.append(this.placeholder);
    else if (this.items.size > 0) this.placeholder.remove();
  }

  #scroll() {
    if (this.stick) this.el.scrollTop = this.el.scrollHeight;
  }

  #mine(data) {
    const lane = data.lane ?? data.message?.lane;
    return !(this.lane && lane && lane !== this.lane);
  }

  #place(id, el, extra = {}) {
    const existing = this.items.get(id);
    if (existing) existing.el.replaceWith(el);
    else this.inner.append(el);
    this.items.set(id, { el, ...extra });
    this.#placeholder();
  }

  #add(m) {
    if (m.role === 'tool') {
      for (const r of m.results || []) this.cards.get(r.callId)?.setResult(r);
      return;
    }
    if (this.lane && m.lane && m.lane !== this.lane) return;
    if (m.role === 'user') {
      if (m.scheduler) {
        this.#place(m.id, h('div', { class: 'msg report' }, h('div', { class: 'who' }, 'Scheduled check')));
        return;
      }
      if (m.report) {
        const label = { finished: 'Finished', running: 'Still running', waiting: 'Waiting on you' }[m.report.status] || 'Report';
        this.#place(m.id, h('div', { class: 'msg report' }, h('div', { class: 'who' }, `Thread · ${label}`), h('div', { class: 'bubble' }, m.content)));
        return;
      }
      const mod = m.speaker === 'mod';
      this.#place(m.id, h('div', { class: `msg ${mod ? 'mod' : 'user'}` }, mod ? h('div', { class: 'who' }, 'Moderator') : null, h('div', { class: 'bubble' }, m.content)));
    } else if (m.role === 'assistant') {
      this.#place(m.id, this.#assistant(m));
    }
  }

  #who(m) {
    if (m.speaker && this.speakers?.[m.speaker]) return this.speakers[m.speaker].name;
    return m.model?.label || m.model?.id || 'Model';
  }

  #head(m) {
    return h(
      'div',
      { class: 'msg-head' },
      h('span', { class: 'who' }, this.#who(m)),
      m.speaker ? h('span', null, m.model?.label || m.model?.id) : m.model?.provider ? h('span', null, m.model.provider) : null,
      m.servedBy ? h('span', { class: 'chip warn', title: 'The selected model declined, so another Claude model answered.' }, `answered by ${m.servedBy}`) : null,
    );
  }

  #assistant(m) {
    const el = h('article', { class: `msg assistant ${m.speaker ? `speaker-${m.speaker}` : ''}` }, this.#head(m));
    if (m.thinking) el.append(h('details', { class: 'thinking' }, h('summary', null, 'Reasoning'), h('div', { class: 'body' }, m.thinking)));
    if (m.content) el.append(renderMarkdown(h('div', { class: 'prose' }), m.content));
    for (const line of (m.notice || '').split('\n').filter(Boolean)) el.append(h('div', { class: 'msg-notice' }, line));
    if (m.error) el.append(h('div', { class: 'msg-error' }, m.error));
    else if (m.stop === 'stopped') el.append(h('div', { class: 'msg-notice' }, 'You stopped this reply.'));
    for (const call of m.serverTools || []) {
      const card = nativeCard(call, this.onOpenArtifact);
      this.cards.set(call.id, card);
      el.append(card.el);
    }
    for (const call of m.toolCalls || []) {
      const card = this.#toolCard(call);
      this.cards.set(call.id, card);
      el.append(card.el);
    }
    if (m.content) {
      const usage = m.usage && (m.usage.input || m.usage.output) ? `${(m.usage.input ?? 0).toLocaleString()} in · ${(m.usage.output ?? 0).toLocaleString()} out` : '';
      el.append(h('div', { class: 'msg-foot' }, h('button', { class: 'btn ghost small', type: 'button', onclick: (e) => copyText(m.content, e.currentTarget) }, 'Copy'), usage ? h('span', { title: 'Tokens used by this reply' }, usage) : null));
    }
    return el;
  }

  // A reply while it is still arriving.
  #live(m) {
    const waiting = h('div', { class: 'waiting', 'aria-label': 'Waiting for the model' }, h('i'), h('i'), h('i'));
    const thinkingBody = h('div', { class: 'body' });
    const thinking = h('details', { class: 'thinking', hidden: true }, h('summary', null, 'Thinking…'), thinkingBody);
    const prose = h('div', { class: 'prose caret', hidden: true });
    const notices = h('div');
    const el = h('article', { class: `msg assistant live ${m.speaker ? `speaker-${m.speaker}` : ''}` }, this.#head(m), thinking, waiting, prose, notices);
    const state = { el, text: '', thinking: '', dirty: false, live: true };
    state.paint = () => {
      state.dirty = false;
      if (!el.isConnected) return;
      if (state.thinking) {
        thinking.hidden = false;
        thinkingBody.textContent = state.thinking;
      }
      if (state.text) {
        waiting.remove();
        prose.hidden = false;
        renderMarkdown(prose, state.text, { copyButtons: false });
      }
      this.#scroll();
    };
    state.touch = () => {
      if (!state.dirty) {
        state.dirty = true;
        requestAnimationFrame(state.paint);
      }
    };
    state.notice = (text) => notices.append(h('div', { class: 'msg-notice' }, text));
    state.server = (call) => {
      waiting.remove();
      const existing = this.cards.get(call.id);
      if (existing?.update) {
        existing.update(call);
      } else {
        const card = nativeCard(call, this.onOpenArtifact);
        this.cards.set(call.id, card);
        prose.before(card.el);
      }
      this.#scroll();
    };
    return state;
  }

  // Applies one event from a run. Safe to replay: everything is keyed by id.
  handle({ type, data }) {
    if (!this.#mine(data)) return;
    const item = data.messageId ? this.items.get(data.messageId) : null;
    switch (type) {
      case 'user_message':
        if (!this.items.has(data.message.id)) this.#add(data.message);
        this.stick = true;
        break;
      case 'message_start': {
        const state = this.#live(data.message);
        this.#place(data.message.id, state.el, state);
        break;
      }
      case 'delta':
        if (item?.live) {
          item.text += data.text;
          item.touch();
        }
        return;
      case 'thinking':
        if (item?.live) {
          item.thinking += data.text;
          item.touch();
        }
        return;
      case 'notice':
        if (item?.live) item.notice(data.text);
        break;
      case 'server_tool':
        if (item?.live) item.server(data.call);
        else this.cards.get(data.call.id)?.update?.(data.call);
        break;
      case 'message_end':
        this.#place(data.message.id, this.#assistant(data.message));
        break;
      case 'message_drop':
        item?.el.remove();
        this.items.delete(data.messageId);
        this.#placeholder();
        break;
      case 'approval_request':
        this.cards.get(data.callId)?.setAwaiting(data.approvalId, data);
        break;
      case 'approval_resolved':
        this.cards.get(data.callId)?.setResolved(data);
        break;
      case 'tool_output':
        this.cards.get(data.callId)?.appendOutput(data.text);
        break;
      case 'tool_message':
        for (const r of data.message.results) this.cards.get(r.callId)?.setResult(r);
        break;
      case 'run_error':
        this.inner.append(h('div', { class: 'msg-error run-error' }, data.message));
        break;
      default:
        return;
    }
    this.#scroll();
  }

  #toolCard(call) {
    if (call.name === 'dispatch_worker' && isHostDispatch(call)) {
      return commandCard(hostDispatchCall(call), { title: hostProduct(call), editable: false });
    }
    if (call.name === 'run_terminal_command' || ACTION_SPEC[call.name]) return commandCard(call);
    if (mediaCall(call)) return mediaCard(call, this.onOpenArtifact);
    if (call.name === 'edit_document' || call.name === 'write_document') return docCard(call, this.onOpenArtifact);
    if (call.name === 'remember') return logCard(call);
    if (PROJECT_LABEL[call.name]) return projectCard(call);
    return docCard(call, null);
  }
}

// ---------------------------------------------------------------- cards

const NATIVE_TITLE = {
  web_search: 'Web search',
  web_fetch: 'Web page',
  code_execution: 'Code',
  bash_code_execution: 'Code',
  text_editor_code_execution: 'File',
};

function snippetOf(call) {
  const input = call.input || {};
  if (call.name === 'web_search' || call.name === 'web_fetch') return String(input.query || input.url || '');
  if (call.name === 'code_execution') return String(input.code || '');
  if (call.name === 'bash_code_execution') return String(input.command || '');
  if (call.name === 'text_editor_code_execution') {
    const head = [input.command || 'file', input.path].filter(Boolean).join(' ');
    const body = input.file_text || input.new_str || input.old_str || '';
    return body ? `${head}\n${String(body).slice(0, 4000)}` : head;
  }
  return '';
}

// A tool Anthropic ran itself: web search, code execution, or a file.
function nativeCard(call, onOpen) {
  const chip = h('span', { class: 'chip' });
  const snippet = h('pre', { class: 'snippet', hidden: true });
  const out = h('pre', { class: 'out', hidden: true });
  const files = h('div');
  const body = h('div', { class: 'tool-body' }, snippet, out, files);
  const title = h('span', null, NATIVE_TITLE[call.name] || 'Tool');
  const el = h('div', { class: 'tool native' }, h('div', { class: 'tool-head' }, title, chip), body);

  const paint = (next) => {
    title.textContent = NATIVE_TITLE[next.name] || title.textContent;
    const text = snippetOf(next);
    snippet.hidden = !text;
    snippet.textContent = text;
    out.hidden = !next.output;
    out.textContent = next.output || '';
    files.replaceChildren(
      ...(next.files || []).map((file) => {
        const name = file.filename || file.id;
        const size = typeof file.sizeBytes === 'number' ? ` · ${file.sizeBytes.toLocaleString()} bytes` : '';
        const label = h('div', { class: 'meta' }, `${name}${size}`);
        const preview = file.preview ? h('pre', { class: 'out' }, file.preview) : null;
        if (file.artifactId && onOpen) {
          return h('button', { class: 'file-link', type: 'button', onclick: () => onOpen(file.artifactId) }, label, preview);
        }
        return h('div', { class: 'file' }, label, preview);
      }),
    );
    if (next.artifactId && onOpen && !(next.files || []).some((file) => file.artifactId === next.artifactId)) {
      files.append(h('button', { class: 'file-link', type: 'button', onclick: () => onOpen(next.artifactId) }, 'Open'));
    }
    if (next.pending) {
      chip.textContent = 'Running…';
      chip.className = 'chip accent';
    } else if (next.isError) {
      chip.textContent = 'Failed';
      chip.className = 'chip bad';
    } else {
      chip.textContent = 'Done';
      chip.className = 'chip ok';
    }
  };
  paint(call);
  return {
    el,
    update: paint,
    setAwaiting() {},
    setResolved() {},
    appendOutput() {},
    setResult() {},
    settleIfOpen() {
      if (chip.textContent === 'Running…') {
        chip.textContent = 'Interrupted';
        chip.className = 'chip bad';
      }
    },
  };
}

const ACTION_SPEC = {
  request_send: {
    title: 'Send',
    approve: 'Approve and send',
    approveEdited: 'Send my edited version',
    deny: 'Don’t send',
    hint: 'Nothing is sent until you approve. No mail account is connected, so an approval is recorded and the message stays here.',
    text: (call) => `To: ${call.input?.to || ''}\n${call.input?.what || ''}`.trim(),
  },
  request_payment: {
    title: 'Payment',
    approve: 'Approve payment',
    approveEdited: 'Approve my edited version',
    deny: 'Don’t pay',
    hint: 'Nothing is paid until you approve. Switchboard does not move money.',
    text: (call) => `${call.input?.amount || ''} to ${call.input?.payee || ''}`.trim(),
  },
  request_delete: {
    title: 'Delete',
    approve: 'Approve and delete',
    approveEdited: 'Delete my edited version',
    deny: 'Don’t delete',
    hint: 'Nothing is deleted until you approve. This removes one library file with this name.',
    text: (call) => String(call.input?.what || ''),
  },
};

// The approval card. A terminal command uses it, and so do a send, a payment,
// and a delete. Nothing happens until the owner presses Approve; the server
// enforces that, this card is only the front door.
function isHostDispatch(call) {
  const worker = String(call.input?.worker || '').trim().toLowerCase();
  return worker === 'claude-code' || worker === 'codex';
}

function hostProduct(call) {
  return String(call.input?.worker || '').trim().toLowerCase() === 'claude-code' ? 'Claude Code' : 'Codex';
}

// The card shows the worker and the task. Approve starts that worker.
// The text is not a shell command, and it cannot be rewritten into one.
function hostDispatchCall(call) {
  const product = hostProduct(call);
  const task = String(call.input?.task || '').trim();
  return {
    ...call,
    input: {
      command: task ? `${product}: ${task}` : product,
      reason: `${product} runs on this computer and can edit files and run commands. Nothing starts until you approve.`,
    },
  };
}

// A command a model wants to run. Nothing happens until the owner presses
// Approve; the server enforces that, this card is only the front door.
function commandCard(call, { title, editable = true } = {}) {
  const spec = ACTION_SPEC[call.name] || null;
  const proposed = spec ? spec.text(call) : String(call.input?.command ?? '');
  const chip = h('span', { class: 'chip' }, 'Proposed');
  const exact = call.name === 'run_terminal_command' ? ' exact' : '';
  const cmd = h('pre', { class: `cmd${exact}`, dir: 'ltr' });
  const why = h('p', { class: 'tool-reason', dir: 'ltr', hidden: true });
  const marked = h('p', { class: 'msg-notice', hidden: true });
  const actions = h('div', { class: 'actions', hidden: true });
  const out = h('pre', { class: 'out', hidden: true });
  const meta = h('div', { class: 'meta', hidden: true });
  const body = h('div', { class: 'tool-body' }, why, marked, cmd, actions, out, meta);
  const el = h('div', { class: spec ? 'tool action' : 'tool' }, h('div', { class: 'tool-head' }, h('span', null, title || (spec ? spec.title : 'Terminal command')), chip), body);
  let settled = false;
  let shown = 0;
  let command = '';
  let reason = '';

  // Everything the card says about the request goes through here.
  const paint = (nextCommand, nextReason = reason) => {
    command = String(nextCommand ?? '');
    reason = String(nextReason ?? '');
    fill(cmd, showHidden(command));
    fill(why, showHidden(reason));
    why.hidden = !reason;
    marked.textContent = 'This contains hidden characters. Each one is marked with its code, like <U+200B>.';
    marked.hidden = withoutHidden(command) === command && withoutHidden(reason) === reason;
  };
  paint(proposed, call.input?.reason);

  const setChip = (text, kind = '') => {
    chip.textContent = text;
    chip.className = `chip ${kind}`;
  };
  const answer = async (payload) => {
    for (const b of actions.querySelectorAll('button')) b.disabled = true;
    try {
      await post(`/api/approvals/${card.approvalId}`, payload);
    } catch (err) {
      // Already answered elsewhere (another tab) or the run ended.
      if (err.status !== 404) fail(err);
    }
  };

  const card = {
    el,
    approvalId: null,
    // The button answers this one request, so the card shows the text that
    // came with it.
    setAwaiting(approvalId, asked = {}) {
      if (settled) return;
      card.approvalId = approvalId;
      paint(asked.command ?? command, asked.reason ?? reason);
      el.classList.add('awaiting');
      setChip('Needs your approval', 'warn');
      let editor = null;
      const approve = h('button', { class: 'btn primary', type: 'button', onclick: () => answer({ decision: 'approve', command: editor ? editor.value : undefined }) }, spec ? spec.approve : 'Approve and run');
      const edit = editable
        ? h('button', {
            class: 'btn',
            type: 'button',
            onclick: () => {
              if (editor) return;
              const plain = withoutHidden(command);
              if (plain !== command) marked.textContent = 'The hidden characters have been taken out of the text below.';
              editor = h('textarea', { class: `cmd${exact}`, dir: 'ltr', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', value: plain });
              cmd.replaceWith(editor);
              approve.textContent = spec ? spec.approveEdited : 'Run my edited version';
              edit.remove();
              editor.focus();
            },
          }, 'Edit first')
        : null;
      const deny = h('button', { class: 'btn danger', type: 'button', onclick: () => answer({ decision: 'deny' }) }, spec ? spec.deny : 'Don’t run');
      actions.replaceChildren(...[approve, edit, deny, h('span', { class: 'hint' }, spec ? spec.hint : 'This runs on the computer hosting Switchboard, with your user account’s permissions. Read it before you approve.')].filter(Boolean));
      actions.hidden = false;
    },
    setResolved({ decision, command: ran }) {
      if (settled) return;
      el.classList.remove('awaiting');
      actions.hidden = true;
      const editor = body.querySelector('textarea.cmd');
      if (editor) editor.replaceWith(cmd);
      if (decision === 'approved') {
        if (ran) paint(ran);
        setChip(spec ? 'Approved' : 'Running…', spec ? 'ok' : 'accent');
        if (!spec) out.hidden = false;
      } else {
        setChip(spec ? 'Declined' : 'Not run', 'bad');
      }
    },
    appendOutput(text) {
      if (settled || shown > SHOWN_OUTPUT_LIMIT) return;
      shown += text.length;
      out.hidden = false;
      const pinned = out.scrollHeight - out.scrollTop - out.clientHeight < 30;
      out.append(text);
      if (pinned) out.scrollTop = out.scrollHeight;
    },
    setResult(r) {
      settled = true;
      el.classList.remove('awaiting');
      actions.hidden = true;
      const m = r.meta;
      if (!m) {
        setChip(spec ? 'Not done' : 'Not run', 'bad');
        out.hidden = false;
        out.textContent = r.output;
        return;
      }
      if (m.command) paint(m.command);
      if (m.action) {
        if (m.decision === 'denied') {
          setChip('You declined', 'bad');
          if (m.note) {
            meta.hidden = false;
            meta.textContent = `Your note: ${m.note}`;
          }
          if (r.output) {
            out.hidden = false;
            out.textContent = r.output;
          }
          return;
        }
        setChip(r.isError ? 'Not done' : 'Approved', r.isError ? 'bad' : 'ok');
        out.hidden = false;
        out.textContent = r.output;
        meta.hidden = false;
        meta.textContent = m.edited ? 'You edited this before approving it' : 'Approved by you';
        return;
      }
      if (m.decision === 'denied') {
        setChip('You declined', 'bad');
        if (m.note) {
          meta.hidden = false;
          meta.textContent = `Your note: ${m.note}`;
        }
        return;
      }
      if (m.timedOut) setChip('Timed out', 'bad');
      else if (m.stopped) setChip('Stopped', 'bad');
      else if (m.exitCode === 0) setChip('Done', 'ok');
      else setChip(`Failed (exit ${m.exitCode ?? '?'})`, 'bad');
      out.hidden = false;
      out.textContent = r.output;
      meta.hidden = false;
      meta.textContent = [m.edited ? 'You edited this command before running it' : 'Approved by you', m.cwd ? `ran in ${m.cwd}` : '', duration(m.durationMs || 0)].filter(Boolean).join(' · ');
    },
    // A call with no recorded outcome and no run still working on it.
    settleIfOpen() {
      if (!settled) setChip('Interrupted', 'bad');
    },
  };
  return card;
}

function mediaCall(call) {
  return call.name === 'generate_image' || call.name === 'edit_image' || call.name === 'generate_video';
}

// An image or video this workspace saved. The element is built here, not from
// the model's HTML, and the address is one this server serves.
function mediaCard(call, onOpen) {
  const titles = { generate_image: 'Image', edit_image: 'Image edit', generate_video: 'Video' };
  const chip = h('span', { class: 'chip accent' }, 'Working…');
  const prompt = String(call.input?.prompt || '');
  const out = h('pre', { class: 'out', hidden: true });
  const frame = h('div');
  const body = h('div', { class: 'tool-body' }, prompt ? h('p', { class: 'tool-reason' }, prompt) : null, out, frame);
  const el = h('div', { class: 'tool' }, h('div', { class: 'tool-head' }, h('span', null, titles[call.name] || 'Media'), chip), body);
  return {
    el,
    setAwaiting() {},
    setResolved() {},
    appendOutput(text) {
      if (!text) return;
      out.hidden = false;
      out.append(text);
    },
    setResult(r) {
      const media = r.meta?.media;
      if (r.isError || !media?.url) {
        chip.textContent = 'Failed';
        chip.className = 'chip bad';
        out.hidden = false;
        out.textContent = r.output || 'The file was not saved.';
        return;
      }
      chip.textContent = 'Done';
      chip.className = 'chip ok';
      const open = r.meta?.artifactId && onOpen ? () => onOpen(r.meta.artifactId) : null;
      if (media.kind === 'video') frame.append(h('video', { class: 'media', src: media.url, controls: true, preload: 'metadata' }));
      else frame.append(h('img', { class: 'media', src: media.url, alt: media.alt || '', onclick: open || undefined }));
      if (open && media.kind !== 'video') frame.classList.add('opens');
      if (open) body.append(h('button', { class: 'btn ghost small', type: 'button', onclick: open }, 'Open'));
      if (media.model) body.append(h('div', { class: 'meta' }, media.model));
    },
    settleIfOpen() {
      if (chip.textContent === 'Working…') {
        chip.textContent = 'Interrupted';
        chip.className = 'chip bad';
      }
    },
  };
}

const PROJECT_LABEL = {
  update_project_memory: 'Project memory',
  read_library_file: 'Library',
  save_to_library: 'Library',
  report_to_coordinator: 'Report',
  start_thread: 'Thread',
  dispatch_worker: 'Worker',
};

function projectLine(call) {
  const input = call.input || {};
  if (call.name === 'update_project_memory') return 'Updated the memory every thread reads.';
  if (call.name === 'read_library_file') return input.name || 'Opened a file.';
  if (call.name === 'save_to_library') return input.name || 'Saved a file.';
  if (call.name === 'report_to_coordinator') return [input.status, input.summary].filter(Boolean).join(': ').slice(0, 240);
  if (call.name === 'start_thread') return input.title || 'Started a thread.';
  if (call.name === 'dispatch_worker') return [input.worker, input.task].filter(Boolean).join(': ').slice(0, 240);
  return call.name || 'Action';
}

// A project action: memory, the library, a report, or a new thread.
function projectCard(call) {
  const chip = h('span', { class: 'chip' }, 'Working…');
  const body = h('div', { class: 'tool-body' }, projectLine(call));
  const el = h('div', { class: 'tool doc' }, h('div', { class: 'tool-head' }, h('span', null, PROJECT_LABEL[call.name] || 'Action'), chip), body);
  return {
    el,
    setAwaiting() {},
    setResolved() {},
    appendOutput() {},
    setResult(r) {
      chip.textContent = r.isError ? 'Not done' : 'Done';
      chip.className = `chip ${r.isError ? 'bad' : 'ok'}`;
      if (r.output) body.append(h('div', { class: r.isError ? 'msg-error' : 'meta' }, String(r.output).slice(0, 500)));
    },
    settleIfOpen() {
      if (chip.textContent === 'Working…') {
        chip.textContent = 'Interrupted';
        chip.className = 'chip bad';
      }
    },
  };
}

// A line the bot added to its own work log.
function logCard(call) {
  const chip = h('span', { class: 'chip' }, 'Working…');
  const body = h('div', { class: 'tool-body' }, String(call.input?.note || ''));
  const el = h('div', { class: 'tool' }, h('div', { class: 'tool-head' }, h('span', null, 'Work log'), chip), body);
  return {
    el,
    setAwaiting() {},
    setResolved() {},
    appendOutput() {},
    setResult(result) {
      chip.textContent = result.isError ? 'Not saved' : 'Saved';
      chip.className = `chip ${result.isError ? 'bad' : 'ok'}`;
    },
    settleIfOpen() {
      if (chip.textContent === 'Working…') {
        chip.textContent = 'Interrupted';
        chip.className = 'chip bad';
      }
    },
  };
}

// An edit a model made to the shared document.
function docCard(call, onOpen) {
  const isEdit = call.name === 'edit_document';
  const chip = h('span', { class: 'chip' }, 'Working…');
  const body = h('div', { class: 'tool-body' });
  if (isEdit) {
    body.append(
      'Replaced a passage.',
      h('div', { class: 'diff' }, h('div', { class: 'del' }, String(call.input?.old_text ?? '')), call.input?.new_text ? h('div', { class: 'ins' }, String(call.input.new_text)) : h('div', { class: 'muted' }, '(deleted)')),
    );
  } else if (call.name === 'write_document') {
    const n = (String(call.input?.content ?? '').match(/\S+/g) || []).length;
    body.append(`Wrote the whole document (${n.toLocaleString()} words).`);
  } else {
    body.append(call.name || 'Tool');
  }
  if (onOpen && (call.name === 'edit_document' || call.name === 'write_document')) {
    body.append(h('button', { class: 'btn ghost small', type: 'button', onclick: () => onOpen('document') }, 'Open'));
  }
  const el = h('div', { class: 'tool doc' }, h('div', { class: 'tool-head' }, h('span', null, 'Document'), chip), body);
  return {
    el,
    setAwaiting() {},
    setResolved() {},
    appendOutput() {},
    setResult(r) {
      chip.textContent = r.isError ? 'No change' : 'Applied';
      chip.className = `chip ${r.isError ? 'bad' : 'ok'}`;
      if (r.isError) body.append(h('div', { class: 'msg-error' }, r.output));
    },
    settleIfOpen() {
      if (chip.textContent === 'Working…') {
        chip.textContent = 'Interrupted';
        chip.className = 'chip bad';
      }
    },
  };
}

// ---------------------------------------------------------------- composer

// The message box. `onSend(text)` may throw to keep the text in the box.
export function composer({ placeholder, onSend, onStop, left = [], allowEmpty = false, sendLabel = 'Send', note = '' }) {
  const area = h('textarea', { rows: 1, placeholder, 'aria-label': placeholder });
  const fit = autosize(area);
  const send = h('button', { class: 'btn primary', type: 'button' }, sendLabel);
  let busy = false;
  let sending = '';

  const submit = async () => {
    if (busy) return onStop?.();
    const text = area.value.trim();
    if (!text && !allowEmpty) return area.focus();
    const kept = area.value;
    sending = kept;
    area.value = '';
    fit();
    try {
      await onSend(text);
    } catch (err) {
      area.value = kept;
      fit();
      fail(err);
    }
    sending = '';
    return undefined;
  };
  send.addEventListener('click', submit);
  area.addEventListener('keydown', (e) => {
    // On a phone, Return makes a new line; the Send button sends.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isCoarse) {
      e.preventDefault();
      if (!busy) submit();
    }
  });

  const el = h('div', { class: 'composer' }, h('div', { class: 'composer-inner' }, area, h('div', { class: 'bar' }, left, h('span', { class: 'grow' }), send)), note ? h('div', { class: 'note' }, note) : null);
  const box = {
    el,
    area,
    // What the owner has written and the server has not taken yet.
    unsent: () => area.value || sending,
    setBusy(value) {
      busy = value;
      send.textContent = value ? 'Stop' : sendLabel;
      send.className = `btn ${value ? 'danger' : 'primary'}`;
    },
    setLabel(label) {
      sendLabel = label;
      if (!busy) send.textContent = label;
    },
    setText(text) {
      area.value = text;
      fit();
      area.focus();
    },
    focus: () => !isCoarse && area.focus(),
  };
  el.box = box;
  return box;
}

// Turns a stored conversation into Markdown for export.
export function toMarkdown(conv, speakers) {
  const lines = [`# ${conv.title || 'Conversation'}`, ''];
  for (const m of conv.messages) {
    if (m.role === 'user') {
      const who = m.scheduler ? 'Scheduled check' : m.report ? 'Thread report' : m.speaker === 'mod' ? 'Moderator' : 'You';
      lines.push(`**${who}**`, '', m.content, '');
    } else if (m.role === 'assistant') {
      const who = m.speaker && speakers?.[m.speaker] ? `${speakers[m.speaker].name} (${m.model?.label || m.model?.id})` : `${m.model?.label || m.model?.id || 'Model'}${m.lane ? ` [${m.lane.toUpperCase()}]` : ''}`;
      lines.push(`**${who}**`, '');
      if (m.content) lines.push(m.content, '');
      for (const call of m.serverTools || []) {
        const title = NATIVE_TITLE[call.name] || 'Tool';
        lines.push(`**${title}**`, '', snippetOf(call) || call.output || '', '');
      }
      for (const call of m.toolCalls || []) {
        if (call.name === 'run_terminal_command') lines.push('Proposed command:', '', '```sh', String(call.input?.command ?? ''), '```', '');
        if (ACTION_SPEC[call.name]) lines.push(`Proposed ${ACTION_SPEC[call.name].title.toLowerCase()}:`, '', ACTION_SPEC[call.name].text(call), '');
      }
      if (m.error) lines.push(`> Error: ${m.error}`, '');
    } else if (m.role === 'tool') {
      for (const r of m.results || []) {
        if (r.name === 'run_terminal_command') lines.push('Result:', '', '```', r.output, '```', '');
      }
    }
  }
  return lines.join('\n');
}

// Sends messages for one conversation and feeds the reply's events to its
// transcript(s). `onEvent` also receives { type: 'finished' } when a run ends
// normally and { type: 'lost' } when the stream ended any other way. `lost`
// comes once the server answers again, with the conversation as it now stands.
export function runSession({ convId, threads, onEvent, onBusy }) {
  let stream = null;
  let runId = null;
  let sawDone = false;
  let lost = false;
  let gone = false;
  let tries = 0;
  let retry = null;

  // The view stays busy until the server says whether the run is still going.
  const recover = async () => {
    let stored;
    try {
      stored = await get(`/api/conversations/${convId}`);
    } catch (err) {
      if (gone || !lost) return;
      if (!err.status || err.status >= 500 || err.status === 429) {
        recoverSoon();
        return;
      }
      lost = false;
      onBusy?.(false);
      fail(err);
      return;
    }
    if (gone || !lost) return;
    lost = false;
    onBusy?.(false);
    onEvent?.({ type: 'lost', data: stored });
  };
  // At once the first time, then further apart, up to every ten seconds.
  const recoverSoon = () => {
    lost = true;
    if (tries === 1) toast('The connection dropped. Trying again…');
    const wait = tries ? Math.min(10_000, 500 * 2 ** tries) : 0;
    tries += 1;
    clearTimeout(retry);
    if (wait) retry = setTimeout(recover, wait);
    else recover();
  };

  const session = {
    get busy() {
      return Boolean(stream) || lost;
    },
    follow(id) {
      stream?.close();
      clearTimeout(retry);
      lost = false;
      runId = id;
      sawDone = false;
      onBusy?.(true);
      stream = followRun(id, (ev) => {
        if (ev.type === 'done') {
          sawDone = true;
          return;
        }
        if (ev.type === 'closed') {
          stream = null;
          if (!sawDone) {
            recoverSoon();
            return;
          }
          onBusy?.(false);
          onEvent?.({ type: 'finished', data: {} });
          return;
        }
        tries = 0;
        for (const t of threads) t.handle(ev);
        onEvent?.(ev);
      });
    },
    async send(body) {
      const res = await post(`/api/conversations/${convId}/send`, body);
      session.follow(res.runId);
    },
    stop() {
      if (runId && session.busy) post(`/api/runs/${runId}/stop`).catch(() => {});
    },
    destroy() {
      gone = true;
      clearTimeout(retry);
      stream?.close();
      stream = null;
    },
  };
  return session;
}
