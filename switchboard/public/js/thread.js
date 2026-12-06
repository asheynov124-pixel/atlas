// A conversation transcript: renders stored messages, follows a reply as it
// streams in, and shows the cards for actions a model asks to take.
import { h, renderMarkdown, copyText, duration, autosize, isCoarse, fail, icon, fileSize } from './util.js';
import { post, followRun } from './api.js';

const SHOWN_OUTPUT_LIMIT = 120_000;

export class Thread {
  constructor({ lane = null, speakers = null, placeholder = null } = {}) {
    this.lane = lane;
    this.speakers = speakers;
    this.items = new Map(); // message id -> { el, live? }
    this.cards = new Map(); // tool call id -> card
    this.stick = true;
    this.placeholder = placeholder;
    this.inner = h('div', { class: 'thread-inner' });
    // Shown once the reader has scrolled up, to get back to the newest message.
    const latest = h('button', { class: 'to-latest', type: 'button', title: 'Jump to the latest', 'aria-label': 'Jump to the latest', onclick: () => { this.stick = true; this.el.scrollTo({ top: this.el.scrollHeight, behavior: 'smooth' }); } }, '↓');
    const latestWrap = h('div', { class: 'to-latest-wrap', hidden: true }, latest);
    this.el = h('div', { class: 'thread' }, this.inner, latestWrap);
    this.el.addEventListener('scroll', () => {
      this.stick = this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight < 80;
      latestWrap.hidden = this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight < 400;
    }, { passive: true });
  }

  // Resolves once replies that have ended are fully typed out (or shortly
  // after, if the page cannot paint), so a redraw does not cut them short.
  idle(maxMs = 2500) {
    return new Promise((resolve) => {
      const started = Date.now();
      const check = () => (!this.typing || Date.now() - started > maxMs ? resolve() : setTimeout(check, 40));
      check();
    });
  }

  setMessages(messages, { running = false } = {}) {
    this.typing = 0;
    this.inner.replaceChildren();
    this.items.clear();
    this.cards.clear();
    // The last reply can be retried; the id before each message says whether
    // other versions exist at that point.
    this.lastReplyId = messages.findLast((m) => m.role === 'assistant')?.id;
    this.before = new Map();
    let previous = 'root';
    for (const m of messages) {
      this.before.set(m.id, previous);
      previous = m.id;
    }
    for (const m of messages) this.#add(m);
    if (!running) for (const card of this.cards.values()) card.settleIfOpen?.();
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
    extra.el = el;
    this.items.set(id, extra);
    this.#placeholder();
  }

  #add(m) {
    if (m.role === 'tool') {
      for (const r of m.results || []) this.cards.get(r.callId)?.setResult(r);
      return;
    }
    if (this.lane && m.lane && m.lane !== this.lane) return;
    if (m.role === 'user') {
      const mod = m.speaker === 'mod';
      this.#place(m.id, h('div', { class: `msg ${mod ? 'mod' : 'user'}` }, mod ? h('div', { class: 'who' }, 'Moderator') : null, this.#attachments(m), m.content ? h('div', { class: 'bubble' }, m.content) : null, this.#userActions(m)));
    } else if (m.role === 'assistant') {
      this.#place(m.id, this.#assistant(m));
    }
  }

  // "2 of 3" with arrows, where this point in the conversation has versions.
  #versionSwitch(m) {
    const after = this.before?.get(m.id);
    const v = after && this.versions?.[after];
    if (!v || !this.actions?.switchVersion) return null;
    const go = (index) => this.actions.switchVersion(after, index);
    return h(
      'span',
      { class: 'versions', title: 'Other versions of the conversation from this point' },
      h('button', { type: 'button', class: 'btn ghost small', disabled: v.active === 0, 'aria-label': 'Earlier version', onclick: () => go(v.active - 1) }, '‹'),
      h('span', null, `${v.active + 1} of ${v.count}`),
      h('button', { type: 'button', class: 'btn ghost small', disabled: v.active === v.count - 1, 'aria-label': 'Later version', onclick: () => go(v.active + 1) }, '›'),
    );
  }

  // Edit under one of the owner's messages, in a chat that allows it.
  #userActions(m) {
    if (!this.actions?.edit || m.speaker) return null;
    const row = h('div', { class: 'msg-actions' });
    const start = () => {
      const area = h('textarea', { rows: Math.min(10, Math.max(2, m.content.split('\n').length)), value: m.content, 'aria-label': 'Edit your message' });
      const editor = h(
        'div',
        { class: 'msg-edit' },
        area,
        h('div', { class: 'row' }, h('button', { class: 'btn primary small', type: 'button', onclick: () => area.value.trim() && this.actions.edit(m.id, area.value.trim()) }, 'Send again'), h('button', { class: 'btn small', type: 'button', onclick: () => editor.replaceWith(row) }, 'Cancel'), h('span', { class: 'muted' }, 'What followed the old wording is kept as a version.')),
      );
      row.replaceWith(editor);
      area.focus();
    };
    row.append(this.#versionSwitch(m) || '', h('button', { class: 'btn ghost small', type: 'button', onclick: start }, 'Edit'));
    return row;
  }

  // Files sent with a message: pictures as thumbnails, the rest as chips.
  #attachments(m) {
    if (!m.attachments?.length) return null;
    const url = (a) => `/api/conversations/${this.convId}/files/${a.id}`;
    return h(
      'div',
      { class: 'attached' },
      m.attachments.map((a) =>
        a.kind === 'image' && this.convId
          ? h('a', { class: 'thumb', href: url(a), target: '_blank', rel: 'noopener', title: a.name }, h('img', { src: url(a), alt: a.name, loading: 'lazy' }))
          : h(this.convId ? 'a' : 'span', { class: 'file-chip', ...(this.convId ? { href: url(a), download: a.name } : {}), title: `${a.name} · ${fileSize(a.size)}` }, icon('file'), h('span', { class: 'name' }, a.name), h('span', { class: 'size' }, fileSize(a.size))),
      ),
    );
  }

  #who(m) {
    if (m.speaker && m.speakerName) return m.speakerName;
    if (m.speaker && this.speakers?.[m.speaker]) return this.speakers[m.speaker].name;
    return m.model?.label || m.model?.id || 'Model';
  }

  #head(m) {
    return h(
      'div',
      { class: 'msg-head' },
      h('span', { class: 'who' }, this.#who(m)),
      m.speaker ? h('span', null, m.model?.label || m.model?.id) : m.model?.provider ? h('span', null, m.model.provider) : null,
      m.effort === 'max' || m.effort === 'xhigh' ? h('span', { class: `chip tier tier-${m.effort}`, title: 'How hard the model was asked to think' }, m.effort === 'max' ? 'Max' : 'Extra high') : null,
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
    for (const call of m.toolCalls || []) {
      const card = cardFor(call);
      this.cards.set(call.id, card);
      el.append(card.el);
    }
    if (m.content) {
      const usage = m.usage && (m.usage.input || m.usage.output) ? `${(m.usage.input ?? 0).toLocaleString()} in · ${(m.usage.output ?? 0).toLocaleString()} out` : '';
      el.append(h('div', { class: 'msg-foot' }, h('button', { class: 'btn ghost small', type: 'button', onclick: (e) => copyText(m.content, e.currentTarget) }, 'Copy'), usage ? h('span', { title: 'Tokens used by this reply' }, usage) : null));
    }
    // Retry sits under the newest reply; the version arrows under the first
    // reply after a point that was retried.
    const retry = this.actions?.retry && m.id === this.lastReplyId ? h('button', { class: 'btn ghost small', type: 'button', title: 'Ask again. To hear from a different model, choose it below first.', onclick: () => this.actions.retry() }, 'Retry') : null;
    const switcher = this.#versionSwitch(m);
    if (retry || switcher) el.append(h('div', { class: 'msg-actions' }, switcher, retry));
    return el;
  }

  // A reply while it is still arriving. Text is typed out a little behind
  // what has been received: fast enough to keep up with any model, steady
  // enough that a burst from the network does not land as a slab.
  #live(m) {
    const tier = m.effort === 'max' || m.effort === 'xhigh' ? m.effort : '';
    const deep = tier ? deepBanner(tier) : null;
    const waiting = h('div', { class: 'waiting', 'aria-label': 'Waiting for the model' }, h('i'), h('i'), h('i'));
    const thinkingBody = h('div', { class: 'body' });
    const thinking = h('details', { class: 'thinking', hidden: true }, h('summary', null, 'Thinking…'), thinkingBody);
    const prose = h('div', { class: 'prose caret', hidden: true });
    const notices = h('div');
    const el = h('article', { class: `msg assistant live ${tier ? `deep-${tier}` : ''} ${m.speaker ? `speaker-${m.speaker}` : ''}` }, this.#head(m), deep?.el, thinking, deep ? null : waiting, prose, notices);
    let text = '';
    let thought = '';
    let thoughtShown = 0;
    let shown = 0;
    let frame = 0;
    let last = 0;
    let after = null;
    const tick = (now) => {
      frame = 0;
      if (!el.isConnected) {
        deep?.stop();
        after?.();
        after = null;
        return;
      }
      if (thought.length !== thoughtShown) {
        thoughtShown = thought.length;
        thinking.hidden = false;
        thinkingBody.textContent = thought;
        deep?.think(thought);
      }
      const backlog = text.length - shown;
      if (backlog > 0 && (now - last >= 28 || after)) {
        // A tenth of what is waiting each step: a trickle types at reading
        // speed, a flood catches up within a few steps.
        let step = REDUCED ? backlog : Math.max(2, Math.ceil(backlog / (after ? 5 : 10)));
        // Never split a character that takes two code units.
        const code = text.charCodeAt(shown + step - 1);
        if (code >= 0xd800 && code <= 0xdbff) step += 1;
        if (!shown) {
          waiting.remove();
          prose.hidden = false;
          deep?.answer();
        }
        shown = Math.min(text.length, shown + step);
        renderMarkdown(prose, text.slice(0, shown), { copyButtons: false });
        last = now;
        this.#scroll();
      }
      if (shown < text.length) frame = requestAnimationFrame(tick);
      else if (after) {
        const done = after;
        after = null;
        done();
      }
    };
    const touch = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    return {
      el,
      live: true,
      addText(t) {
        text += t;
        touch();
      },
      addThinking(t) {
        thought += t;
        touch();
      },
      notice: (t) => notices.append(h('div', { class: 'msg-notice' }, t)),
      // Runs `done` once everything received has been typed out.
      settle(done) {
        deep?.stop();
        if (shown >= text.length || !el.isConnected || document.hidden) return done();
        after = done;
        touch();
        return undefined;
      },
    };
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
        if (item?.live) item.addText(data.text);
        return;
      case 'thinking':
        if (item?.live) item.addThinking(data.text);
        return;
      case 'notice':
        if (item?.live) item.notice(data.text);
        break;
      case 'message_end': {
        // Built now, so its command cards exist for the events that follow;
        // shown once the typing has caught up.
        const final = this.#assistant(data.message);
        if (item?.live) {
          this.typing = (this.typing || 0) + 1;
          item.settle(() => {
            this.typing -= 1;
            if (this.items.get(data.message.id) === item) {
              this.#place(data.message.id, final);
              this.#scroll();
            }
          });
          return;
        }
        this.#place(data.message.id, final);
        break;
      }
      case 'message_drop':
        item?.el.remove();
        this.items.delete(data.messageId);
        this.#placeholder();
        break;
      case 'approval_request':
        this.cards.get(data.callId)?.setAwaiting(data.approvalId);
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
}

const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The panel shown while a model works at one of the two highest thinking
// levels: a live clock, the line it is reasoning about right now, and
// motion that says the machine is busy. Max gets the full aurora; extra
// high a quieter, single-colour version.
function deepBanner(tier) {
  const started = Date.now();
  const clock = h('span', { class: 'deep-clock' }, '0:00');
  const label = h('span', { class: 'deep-label' }, tier === 'max' ? 'Max thinking' : 'Extra-high thinking');
  const line = h('div', { class: 'deep-line' }, tier === 'max' ? 'Taking the long way round: every angle, checked twice.' : 'Working through it carefully.');
  const bars = h('span', { class: 'deep-bars', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'), h('i'));
  const orb = h('span', { class: 'deep-orb', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
  const el = h('div', { class: `deep tier-${tier}`, role: 'status' }, h('div', { class: 'deep-top' }, orb, label, bars, clock), line);
  const elapsed = () => {
    const sec = Math.floor((Date.now() - started) / 1000);
    return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  };
  let timer = setInterval(() => {
    if (!el.isConnected) return stop();
    clock.textContent = elapsed();
    return undefined;
  }, 1000);
  let lastSwap = 0;
  let current = '';
  function stop() {
    clearInterval(timer);
    timer = null;
  }
  return {
    el,
    stop,
    // The sentence the model is on, changed at most once a second so it can be read.
    think(all) {
      const now = Date.now();
      if (now - lastSwap < 1000) return;
      const tail = all.slice(-400).split(/\n+/).map((x) => x.trim()).filter(Boolean).pop() || '';
      const snippet = tail.replace(/[*_`#>]/g, '').slice(-110);
      if (!snippet || snippet === current) return;
      current = snippet;
      lastSwap = now;
      line.classList.remove('swap');
      void line.offsetWidth;
      line.textContent = snippet.length < tail.length ? `…${snippet}` : snippet;
      line.classList.add('swap');
    },
    // The answer has started: fold down to a one-line summary.
    answer() {
      if (el.classList.contains('answering')) return;
      el.classList.add('answering');
      label.textContent = `Thought for ${elapsed()}`;
      stop();
    },
  };
}

// ---------------------------------------------------------------- cards

// A command a model wants to run. Nothing happens until the owner presses
// Approve; the server enforces that, this card is only the front door.
function commandCard(call) {
  const proposed = String(call.input?.command ?? '');
  const chip = h('span', { class: 'chip' }, 'Proposed');
  const cmd = h('pre', { class: 'cmd' }, proposed);
  const actions = h('div', { class: 'actions', hidden: true });
  const out = h('pre', { class: 'out', hidden: true });
  const meta = h('div', { class: 'meta', hidden: true });
  const body = h('div', { class: 'tool-body' }, call.input?.reason ? h('p', { class: 'tool-reason' }, call.input.reason) : null, cmd, actions, out, meta);
  const el = h('div', { class: 'tool' }, h('div', { class: 'tool-head' }, h('span', null, 'Terminal command'), chip), body);
  let settled = false;
  let shown = 0;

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
    setAwaiting(approvalId) {
      if (settled) return;
      card.approvalId = approvalId;
      el.classList.add('awaiting');
      setChip('Needs your approval', 'warn');
      let editor = null;
      const approve = h('button', { class: 'btn primary', type: 'button', onclick: () => answer({ decision: 'approve', command: editor ? editor.value : undefined }) }, 'Approve and run');
      const edit = h('button', {
        class: 'btn',
        type: 'button',
        onclick: () => {
          if (editor) return;
          editor = h('textarea', { class: 'cmd', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', value: proposed });
          cmd.replaceWith(editor);
          approve.textContent = 'Run my edited version';
          edit.remove();
          editor.focus();
        },
      }, 'Edit first');
      const deny = h('button', { class: 'btn danger', type: 'button', onclick: () => answer({ decision: 'deny' }) }, 'Don’t run');
      actions.replaceChildren(approve, edit, deny, h('span', { class: 'hint' }, 'This runs on the computer hosting Switchboard, with your user account’s permissions. Read it before you approve.'));
      actions.hidden = false;
    },
    setResolved({ decision, command }) {
      if (settled) return;
      el.classList.remove('awaiting');
      actions.hidden = true;
      const editor = body.querySelector('textarea.cmd');
      if (editor) editor.replaceWith(cmd);
      if (decision === 'approved') {
        cmd.textContent = command;
        setChip('Running…', 'accent');
        out.hidden = false;
      } else {
        setChip('Not run', 'bad');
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
        setChip('Not run', 'bad');
        out.hidden = false;
        out.textContent = r.output;
        return;
      }
      cmd.textContent = m.command;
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

// A search or a page read. These run without asking, so the card is the
// record of what the model looked at.
function cardFor(call) {
  if (call.name === 'run_terminal_command') return commandCard(call);
  if (call.name === 'web_search' || call.name === 'read_page') return webCard(call);
  if (call.name === 'make_file' || /_channel_file/.test(call.name)) return noteCard(call);
  return docCard(call);
}

// A file handed to the Make page, or a look into the channel's reference files.
function noteCard(call) {
  const made = call.name === 'make_file';
  const title = made ? 'Made a file' : call.name === 'search_channel_files' ? 'Searched the channel files' : call.name === 'read_channel_file' ? 'Read a channel file' : 'Listed the channel files';
  const subject = made ? String(call.input?.name ?? '') : String(call.input?.query ?? call.input?.name ?? '');
  const chip = h('span', { class: 'chip' }, 'Working…');
  const detail = h('div', { class: 'web-detail' });
  const el = h('div', { class: 'tool web' }, h('div', { class: 'tool-head' }, h('span', null, title), chip), h('div', { class: 'tool-body' }, subject ? h('div', { class: 'web-subject' }, subject) : null, detail));
  return {
    el,
    setAwaiting() {},
    setResolved() {},
    appendOutput() {},
    setResult(r) {
      chip.textContent = r.isError ? 'Failed' : made ? 'On the Make page' : 'Done';
      chip.className = `chip ${r.isError ? 'bad' : 'ok'}`;
      if (r.isError) detail.replaceChildren(h('span', { class: 'muted' }, r.output));
      else detail.replaceChildren(h('span', { class: 'muted' }, r.meta?.summary || ''), made && r.meta?.madeId ? h('a', { href: `#/make/${r.meta.madeId}`, style: 'margin-left:0.6rem' }, 'Open') : null);
    },
    settleIfOpen() {
      if (chip.textContent === 'Working…') {
        chip.textContent = 'Interrupted';
        chip.className = 'chip bad';
      }
    },
  };
}

function webCard(call) {
  const search = call.name === 'web_search';
  const chip = h('span', { class: 'chip' }, search ? 'Searching…' : 'Reading…');
  const subject = search ? String(call.input?.query ?? '') : String(call.input?.url ?? '');
  const detail = h('div', { class: 'web-detail' });
  const el = h('div', { class: 'tool web' }, h('div', { class: 'tool-head' }, h('span', null, search ? 'Web search' : 'Read a page'), chip), h('div', { class: 'tool-body' }, h('div', { class: 'web-subject' }, subject), detail));
  const hostOf = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  };
  // Only web addresses become links; anything else is shown as text.
  const link = (url, text) => (/^https?:\/\//i.test(url) ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text) : h('span', null, text));
  return {
    el,
    setAwaiting() {},
    setResolved() {},
    appendOutput() {},
    setResult(r) {
      if (r.isError) {
        chip.textContent = 'Failed';
        chip.className = 'chip bad';
        detail.replaceChildren(h('span', { class: 'muted' }, r.output));
      } else if (search) {
        const results = r.meta?.results || [];
        chip.textContent = `${results.length} ${results.length === 1 ? 'result' : 'results'}`;
        chip.className = 'chip ok';
        detail.replaceChildren(h('ol', { class: 'web-results' }, results.map((x) => h('li', null, link(x.url, x.title || x.url), h('span', { class: 'muted' }, ` ${hostOf(x.url)}`)))));
      } else {
        chip.textContent = r.meta?.cut ? 'Read (first part)' : 'Read';
        chip.className = 'chip ok';
        detail.replaceChildren(link(r.meta?.url || subject, r.meta?.title || hostOf(r.meta?.url || subject)), h('span', { class: 'muted' }, ` ${hostOf(r.meta?.url || subject)} · ${(r.meta?.chars || 0).toLocaleString()} characters`));
      }
    },
  };
}

// An edit a model made to the shared document.
function docCard(call) {
  const isEdit = call.name === 'edit_document';
  const chip = h('span', { class: 'chip' }, 'Working…');
  const body = h('div', { class: 'tool-body' });
  if (isEdit) {
    body.append(
      'Replaced a passage.',
      h('div', { class: 'diff' }, h('div', { class: 'del' }, String(call.input?.old_text ?? '')), call.input?.new_text ? h('div', { class: 'ins' }, String(call.input.new_text)) : h('div', { class: 'muted' }, '(deleted)')),
    );
  } else {
    const n = (String(call.input?.content ?? '').match(/\S+/g) || []).length;
    body.append(`Wrote the whole document (${n.toLocaleString()} words).`);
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
// Reads a file the owner picked into the form the server takes. A picture
// too big for the model services is scaled down first.
const MAX_IMAGE_BYTES = 4_500_000;
export async function readAttachment(file) {
  let blob = file;
  let name = file.name || 'pasted image';
  if (/^image\/(png|jpeg|webp)$/.test(file.type) && file.size > MAX_IMAGE_BYTES) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = h('canvas', { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    name = name.replace(/\.(png|webp|jpe?g)$/i, '') + '.jpg';
  }
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`"${name}" could not be read.`));
    reader.readAsDataURL(blob);
  });
  return { name, type: blob.type || file.type || '', size: blob.size, data: url.slice(url.indexOf(',') + 1), preview: /^image\//.test(blob.type) ? url : null };
}

// `attach: true` adds a paperclip, and takes pasted and dropped files;
// onSend then receives (text, files).
export function composer({ placeholder, onSend, onStop, left = [], allowEmpty = false, sendLabel = 'Send', note = '', attach = false }) {
  const area = h('textarea', { rows: 1, placeholder, 'aria-label': placeholder });
  const fit = autosize(area);
  // The plain Send is an arrow; a named action ("Start", "Continue") keeps its word.
  const send = h('button', { type: 'button' });
  let busy = false;
  const paintSend = () => {
    const word = !busy && sendLabel !== 'Send';
    send.className = `btn send ${busy ? 'danger' : 'primary'}${word ? ' word' : ''}`;
    send.replaceChildren(busy ? icon('stop') : word ? sendLabel : icon('send'));
    send.title = busy ? 'Stop' : sendLabel;
    send.setAttribute('aria-label', busy ? 'Stop' : sendLabel);
  };
  paintSend();

  let pending = [];
  const tray = h('div', { class: 'attach-tray', hidden: true });
  const paintTray = () => {
    tray.hidden = !pending.length;
    tray.replaceChildren(
      ...pending.map((f) =>
        h(
          'span',
          { class: 'file-chip pending', title: `${f.name} · ${fileSize(f.size)}` },
          f.preview ? h('img', { src: f.preview, alt: '' }) : icon('file'),
          h('span', { class: 'name' }, f.name),
          h('span', { class: 'size' }, fileSize(f.size)),
          h('button', { type: 'button', class: 'x', 'aria-label': `Remove ${f.name}`, onclick: () => { pending = pending.filter((p) => p !== f); paintTray(); } }, '×'),
        ),
      ),
    );
  };
  const addFiles = async (list) => {
    for (const file of [...list]) {
      if (pending.length >= 8) {
        fail(new Error('A message can carry at most 8 files.'));
        break;
      }
      try {
        pending.push(await readAttachment(file));
      } catch (err) {
        fail(err);
      }
    }
    paintTray();
  };
  const picker = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { addFiles(picker.files).then(() => (picker.value = '')); } });
  const clip = attach ? h('button', { class: 'btn ghost tool-btn', type: 'button', title: 'Attach images, PDFs or text files', 'aria-label': 'Attach files', onclick: () => picker.click() }, icon('clip')) : null;
  if (attach) {
    area.addEventListener('paste', (e) => {
      if (!e.clipboardData?.files?.length) return;
      e.preventDefault();
      addFiles(e.clipboardData.files);
    });
  }

  const submit = async () => {
    if (busy) return onStop?.();
    const text = area.value.trim();
    if (!text && !allowEmpty && !pending.length) return area.focus();
    const kept = area.value;
    const keptFiles = pending;
    area.value = '';
    pending = [];
    paintTray();
    fit();
    try {
      await onSend(text, keptFiles.map(({ name, type, data }) => ({ name, type, data })));
    } catch (err) {
      area.value = kept;
      pending = keptFiles;
      paintTray();
      fit();
      fail(err);
    }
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

  const inner = h('div', { class: 'composer-inner' }, tray, area, h('div', { class: 'bar' }, h('div', { class: 'bar-tools' }, clip, left), send), picker);
  if (attach) {
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    inner.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); inner.classList.add('dropping'); } });
    inner.addEventListener('dragleave', () => inner.classList.remove('dropping'));
    inner.addEventListener('drop', (e) => {
      inner.classList.remove('dropping');
      if (!hasFiles(e)) return;
      e.preventDefault();
      addFiles(e.dataTransfer.files);
    });
  }
  const el = h('div', { class: 'composer' }, inner, note ? h('div', { class: 'note' }, note) : null);
  return {
    el,
    area,
    setBusy(value) {
      busy = value;
      paintSend();
    },
    setLabel(label) {
      sendLabel = label;
      paintSend();
    },
    setText(text) {
      area.value = text;
      fit();
      if (!isCoarse) area.focus();
    },
    focus: () => !isCoarse && area.focus(),
  };
}

// Turns a stored conversation into Markdown for export.
// A conversation as labelled sections: who spoke, and what they said in
// Markdown. Word export and the print view are built from this.
export function toSections(conv, speakers) {
  const sections = [];
  for (const m of conv.messages) {
    if (m.role === 'user') {
      const files = m.attachments?.length ? `*Attached: ${m.attachments.map((a) => a.name).join(', ')}*\n\n` : '';
      sections.push({ label: m.speaker === 'mod' ? 'Moderator' : 'You', markdown: files + m.content });
    } else if (m.role === 'assistant') {
      const model = m.model?.label || m.model?.id || 'Model';
      const label = m.speaker && (m.speakerName || speakers?.[m.speaker]) ? `${m.speakerName || speakers[m.speaker].name} · ${model}` : `${model}${m.lane ? ` · column ${m.lane.toUpperCase()}` : ''}`;
      const parts = [];
      if (m.content) parts.push(m.content);
      for (const call of m.toolCalls || []) {
        if (call.name === 'run_terminal_command') parts.push(`Proposed command:\n\n\`\`\`sh\n${String(call.input?.command ?? '')}\n\`\`\``);
      }
      if (m.error) parts.push(`> Error: ${m.error}`);
      if (parts.length) sections.push({ label, markdown: parts.join('\n\n') });
    } else if (m.role === 'tool') {
      for (const r of m.results || []) {
        if (r.name === 'run_terminal_command') sections.push({ label: 'Command result', markdown: `\`\`\`\n${r.output}\n\`\`\`` });
      }
    }
  }
  return sections;
}

export function toMarkdown(conv, speakers) {
  const lines = [`# ${conv.title || 'Conversation'}`, ''];
  for (const m of conv.messages) {
    if (m.role === 'user') {
      lines.push(`**${m.speaker === 'mod' ? 'Moderator' : 'You'}**`, '', m.content, '');
    } else if (m.role === 'assistant') {
      const who = m.speaker && (m.speakerName || speakers?.[m.speaker]) ? `${m.speakerName || speakers[m.speaker].name} (${m.model?.label || m.model?.id})` : `${m.model?.label || m.model?.id || 'Model'}${m.lane ? ` [${m.lane.toUpperCase()}]` : ''}`;
      lines.push(`**${who}**`, '');
      if (m.content) lines.push(m.content, '');
      for (const call of m.toolCalls || []) {
        if (call.name === 'run_terminal_command') lines.push('Proposed command:', '', '```sh', String(call.input?.command ?? ''), '```', '');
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
// normally and { type: 'lost' } when the stream ended any other way.
export function runSession({ convId, threads, onEvent, onBusy }) {
  for (const t of threads) t.convId = convId;
  let stream = null;
  let runId = null;
  let sawDone = false;
  const session = {
    get busy() {
      return Boolean(stream);
    },
    follow(id) {
      stream?.close();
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
          onBusy?.(false);
          onEvent?.({ type: sawDone ? 'finished' : 'lost', data: {} });
          return;
        }
        for (const t of threads) t.handle(ev);
        onEvent?.(ev);
      });
    },
    async send(body) {
      const res = await post(`/api/conversations/${convId}/send`, body);
      session.follow(res.runId);
    },
    stop() {
      if (runId && stream) post(`/api/runs/${runId}/stop`).catch(() => {});
    },
    destroy() {
      stream?.close();
      stream = null;
    },
  };
  return session;
}
