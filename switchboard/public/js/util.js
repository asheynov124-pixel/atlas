// Small DOM helpers shared by every screen.
import { isWorkspaceMediaSrc } from './media-src.js';

// h('div', { class: 'x', onclick: fn }, child, 'text', [more])
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'value' || key === 'checked' || key === 'disabled' || key === 'readOnly' || key === 'hidden' || key === 'open') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(el, child);
    else el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function clear(el) {
  el.replaceChildren();
  return el;
}

// Replaces an element's children. Unlike replaceChildren, nested arrays and
// empty values are fine.
export function fill(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

// Characters that take no room on screen, look like an ordinary space, or
// change the order text is drawn in. An emoji is matched first, so the
// joiners that belong inside one are left alone.
const HIDDEN = /\p{Extended_Pictographic}[\p{Emoji_Modifier}\uFE0F]?(?:\u200D\p{Extended_Pictographic}[\p{Emoji_Modifier}\uFE0F]?)*|((?![\t\n ])[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800])/gu;

// Text as a list of children for h() or fill(), with each such character
// drawn as its code. An approval has to show exactly what it is for.
export function showHidden(text) {
  const parts = [];
  let from = 0;
  for (const match of text.matchAll(HIDDEN)) {
    if (!match[1]) continue;
    const code = match[1].codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
    parts.push(text.slice(from, match.index), h('mark', { title: 'A character you would not otherwise see' }, `<U+${code}>`));
    from = match.index + match[1].length;
  }
  parts.push(text.slice(from));
  return parts.filter((part) => part !== '');
}

// The same text with those characters taken out, for a box the owner edits.
export function withoutHidden(text) {
  return text.replace(HIDDEN, (all, hidden) => (hidden ? (/[\p{Z}\u2800]/u.test(hidden) ? ' ' : '') : all));
}

// ---------------------------------------------------------------- markdown

const purifyConfig = {
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'svg', 'math'],
  FORBID_ATTR: ['style', 'class', 'id', 'name', 'srcset', 'autoplay'],
  ADD_ATTR: ['controls', 'poster', 'preload'],
};
let hooked = false;

// Model output is untrusted: it is converted to HTML, then stripped down to
// plain formatting tags before it touches the page.
export function markdown(text) {
  if (!hooked) {
    window.DOMPurify.addHook('afterSanitizeAttributes', (node) => {
      if (node.tagName === 'A') {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer nofollow');
      }
      // Images, video and audio stay only when this workspace saved them.
      if (node.tagName === 'IMG' || node.tagName === 'VIDEO' || node.tagName === 'AUDIO' || node.tagName === 'SOURCE') {
        const src = node.getAttribute('src') || '';
        const poster = node.getAttribute('poster') || '';
        if (!isWorkspaceMediaSrc(src) || (poster && !isWorkspaceMediaSrc(poster))) node.remove();
      }
    });
    hooked = true;
  }
  const html = window.marked.parse(text || '', { gfm: true, breaks: true, async: false });
  return window.DOMPurify.sanitize(html, purifyConfig);
}

export function renderMarkdown(el, text, { copyButtons = true } = {}) {
  el.innerHTML = markdown(text);
  if (copyButtons) {
    for (const pre of el.querySelectorAll('pre')) {
      pre.append(h('button', { class: 'btn small copy', type: 'button', onclick: (e) => copyText(pre.querySelector('code')?.textContent ?? pre.textContent, e.currentTarget) }, 'Copy'));
    }
  }
  return el;
}

// ---------------------------------------------------------------- feedback

let toastHost;
export function toast(message, kind = '') {
  toastHost ||= document.body.appendChild(h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
  const el = h('div', { class: `toast ${kind}` }, message);
  toastHost.append(el);
  setTimeout(() => el.remove(), kind === 'bad' ? 7000 : 3200);
}

export function fail(err) {
  if (err?.status === 401) return;
  toast(err?.message || String(err), 'bad');
}

export async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = h('textarea', { value: text, style: 'position:fixed;opacity:0' });
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  if (button) {
    const old = button.textContent;
    button.textContent = 'Copied';
    setTimeout(() => (button.textContent = old), 1200);
  } else {
    toast('Copied');
  }
}

export function download(filename, text, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// A small dialog. Resolves with the pressed button's value, or null.
export function dialog({ title, body, actions }) {
  return new Promise((resolve) => {
    const close = (value) => {
      back.remove();
      document.removeEventListener('keydown', onKey);
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(null);
    };
    const back = h(
      'div',
      { class: 'modal-back', onmousedown: (e) => e.target === back && close(null) },
      h(
        'div',
        { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
        h('h3', null, title),
        typeof body === 'string' ? h('p', null, body) : body,
        h('div', { class: 'actions' }, actions.map((a) => h('button', { class: `btn ${a.class || ''}`, type: 'button', onclick: () => close(typeof a.value === 'function' ? a.value() : a.value) }, a.label))),
      ),
    );
    document.addEventListener('keydown', onKey);
    document.body.append(back);
    (back.querySelector('input, textarea') || back.querySelector('.btn.primary, .btn.solid') || back.querySelector('.btn'))?.focus();
  });
}

export function confirmBox(title, body, okLabel = 'OK', danger = false) {
  return dialog({ title, body, actions: [{ label: 'Cancel', value: false }, { label: okLabel, value: true, class: danger ? 'danger solid' : 'primary' }] }).then(Boolean);
}

export async function promptBox(title, body, initial = '', okLabel = 'Save') {
  const input = h('input', { type: 'text', value: initial });
  input.addEventListener('keydown', (e) => e.key === 'Enter' && input.closest('.modal').querySelector('.btn.primary').click());
  const result = await dialog({
    title,
    body: h('div', null, body ? h('p', null, body) : null, input),
    actions: [{ label: 'Cancel', value: null }, { label: okLabel, value: () => input.value.trim(), class: 'primary' }],
  });
  return result || null;
}

// A floating menu anchored under a button.
export function openMenu(anchor, items) {
  document.querySelector('.menu')?.remove();
  const menu = h('div', { class: 'menu', role: 'menu' }, items.filter(Boolean).map((item) => h('button', { type: 'button', class: item.danger ? 'danger' : '', onclick: () => { close(); item.run(); } }, item.label)));
  const close = () => {
    menu.remove();
    document.removeEventListener('mousedown', outside, true);
  };
  const outside = (e) => !menu.contains(e.target) && close();
  document.body.append(menu);
  place(menu, anchor, 'right');
  setTimeout(() => document.addEventListener('mousedown', outside, true));
}

export function place(floating, anchor, align = 'left') {
  const r = anchor.getBoundingClientRect();
  const w = floating.offsetWidth;
  const hgt = floating.offsetHeight;
  let left = align === 'right' ? r.right - w : r.left;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  let top = r.bottom + 6;
  if (top + hgt > window.innerHeight - 8) top = Math.max(8, r.top - hgt - 6);
  floating.style.left = `${left}px`;
  floating.style.top = `${top}px`;
}

// ---------------------------------------------------------------- misc

export const isCoarse = window.matchMedia('(pointer: coarse)').matches;

export function debounce(fn, ms) {
  let timer;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
  wrapped.flush = (...args) => {
    clearTimeout(timer);
    return fn(...args);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function when(ts) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function duration(ms) {
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

export function words(text) {
  const n = (text.trim().match(/\S+/g) || []).length;
  return `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`;
}

// Grows a textarea with its content, up to its CSS max-height.
export function autosize(area) {
  const fit = () => {
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
  };
  area.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return fit;
}

export const icons = {
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  projects: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>',
  tasks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7h11M9 12h11M9 17h11"/><path d="M4.5 7.2l1.2 1.2 2-2.2M4.5 12.2l1.2 1.2 2-2.2M4.5 17.2l1.2 1.2 2-2.2"/></svg>',
  bots: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="7" width="12" height="11" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M9.5 12h.01M14.5 12h.01M9 16h6"/></svg>',
  research: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6"/><path d="M20 20l-3.5-3.5"/></svg>',
  duet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h11v8H7l-4 3z"/><path d="M17 9h4v8l-3-2h-7v-2"/></svg>',
  terminal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="3"/><circle cx="17" cy="17" r="3"/><path d="M7 10c0 5 10-1 10 4"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="20" height="20"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="16" height="16"><path d="M12 5v14M5 12h14"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
};

export function icon(name) {
  const span = document.createElement('span');
  span.style.display = 'inline-flex';
  span.innerHTML = icons[name];
  return span.firstElementChild;
}
