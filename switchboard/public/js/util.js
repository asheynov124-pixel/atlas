// Small DOM helpers shared by every screen.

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

// ---------------------------------------------------------------- markdown

const purifyConfig = {
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'video', 'audio', 'img', 'svg', 'math'],
  FORBID_ATTR: ['style', 'class', 'id', 'name'],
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
  // Text gets a charset; binary files (a Word document) are passed through as they are.
  const url = URL.createObjectURL(new Blob([text], { type: typeof text === 'string' ? `${type};charset=utf-8` : type }));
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
  // On a phone these are sheets pinned to the bottom edge (see the
  // stylesheet); a dimmed backdrop goes behind them and the keyboard is put
  // away so it cannot sit on top of the choices.
  if (window.matchMedia('(max-width: 860px)').matches) {
    document.activeElement?.blur?.();
    const scrim = h('div', { class: 'sheet-scrim' });
    floating.before(scrim);
    const watch = new MutationObserver(() => {
      if (!floating.isConnected) {
        scrim.remove();
        watch.disconnect();
      }
    });
    watch.observe(document.body, { childList: true });
    return;
  }
  // The visible area: smaller than the window while an on-screen keyboard is up.
  const vv = window.visualViewport;
  const viewW = vv?.width || window.innerWidth;
  const viewH = vv?.height || window.innerHeight;
  const r = anchor.getBoundingClientRect();
  const w = floating.offsetWidth;
  const hgt = floating.offsetHeight;
  let left = align === 'right' ? r.right - w : r.left;
  left = Math.max(8, Math.min(left, viewW - w - 8));
  let top = r.bottom + 6;
  if (top + hgt > viewH - 8) top = Math.max(8, r.top - hgt - 6);
  floating.style.left = `${left}px`;
  floating.style.top = `${top}px`;
}

// Keeps the page exactly as tall as what can be seen, so when a phone's
// keyboard opens the message box rides up with it instead of hiding under it.
export function watchViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  const apply = () => {
    root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
    // iOS scrolls the whole page to reveal a focused field; put it back.
    if (vv.offsetTop > 0 && window.scrollY) window.scrollTo(0, 0);
  };
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  apply();
}

// A swipe in from the left edge opens the drawer; a swipe left closes it.
// The drawer follows the finger and settles on release.
export function swipeDrawer(shell, drawer) {
  let startX = 0;
  let startY = 0;
  let mode = null; // 'open' | 'close' once the gesture is clearly sideways
  let tracking = false;
  let width = 0;
  const narrow = () => window.matchMedia('(max-width: 860px)').matches;
  shell.addEventListener('touchstart', (e) => {
    if (!narrow() || e.touches.length !== 1) return;
    const t = e.touches[0];
    const open = shell.classList.contains('drawer');
    if (!open && t.clientX > 28) return;
    // Sideways scrollers (the tool row, tables, code) keep their own swipes.
    if (!open && e.target.closest?.('.bar-tools, pre, table, .tabs')) return;
    tracking = true;
    mode = null;
    startX = t.clientX;
    startY = t.clientY;
    width = drawer.offsetWidth;
  }, { passive: true });
  shell.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    const t = e.touches[0];
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (!mode) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dy) > Math.abs(dx)) { tracking = false; return; }
      const open = shell.classList.contains('drawer');
      if ((open && dx > 0) || (!open && dx < 0)) { tracking = false; return; }
      mode = open ? 'close' : 'open';
      shell.classList.add('dragging');
    }
    const x = mode === 'open' ? Math.min(0, -width + dx) : Math.max(-width, Math.min(0, dx));
    drawer.style.transform = `translateX(${x}px)`;
  }, { passive: true });
  const end = (e) => {
    if (!tracking) return;
    tracking = false;
    if (!mode) return;
    const dx = (e.changedTouches?.[0]?.clientX ?? startX) - startX;
    shell.classList.remove('dragging');
    drawer.style.transform = '';
    const far = Math.abs(dx) > Math.min(90, width / 3);
    if (mode === 'open') shell.classList.toggle('drawer', far);
    else shell.classList.toggle('drawer', !far);
    mode = null;
  };
  shell.addEventListener('touchend', end);
  shell.addEventListener('touchcancel', end);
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

export function fileSize(n) {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : n >= 1000 ? `${Math.round(n / 1000)} KB` : `${n} B`;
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
  duet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h11v8H7l-4 3z"/><path d="M17 9h4v8l-3-2h-7v-2"/></svg>',
  terminal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="3"/><circle cx="17" cy="17" r="3"/><path d="M7 10c0 5 10-1 10 4"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="20" height="20"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M20.5 11.5l-8.4 8.4a5 5 0 01-7.1-7.1l8.7-8.7a3.3 3.3 0 014.7 4.7l-8.6 8.6a1.7 1.7 0 01-2.4-2.4l7.9-7.9"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" width="16" height="16"><path d="M12 5v14M5 12h14"/></svg>',
  globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/></svg>',
  prompt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M6 4h12v16l-6-4-6 4z"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M4 20l4-1L19 8l-3-3L5 16z"/></svg>',
  make: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
};

export function icon(name) {
  const span = document.createElement('span');
  span.style.display = 'inline-flex';
  span.innerHTML = icons[name];
  return span.firstElementChild;
}
