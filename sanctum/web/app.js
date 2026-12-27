// Sanctum Web: the interface. No frameworks, no network calls except the AI providers you add keys for.
import * as V from './vault.js';
import { openEditor } from './editor.js';
import { openCamera } from './camera.js';
import { openTrimmer } from './trim.js';

const VERSION = '1.2.0';
const app = document.getElementById('app');

// ---------- tiny DOM helper ----------

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v; // static markup only (icons)
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const ICON = {
  mark: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M14 56V30a18 18 0 0 1 36 0v26" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/><path d="M22 56V31a10 10 0 0 1 20 0v25" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".55"/><circle cx="32" cy="37" r="3.6" fill="currentColor"/><path d="M32 40v7" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/><path d="M8 56h48" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/></svg>',
  library: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/></svg>',
  albums: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="15" rx="2.4"/><path d="M6 3.5h12" /></svg>',
  studio: '<svg viewBox="0 0 24 24"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>',
  settings: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-9.2-9A5 5 0 0 1 12 6.3 5 5 0 0 1 21.2 11C19 15.6 12 20 12 20z"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/></svg>',
  face: '<svg viewBox="0 0 24 24"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.5v1M15 9.5v1M12 9.5v4h-1M9.5 16a4 4 0 0 0 5 0"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M9 6h11v12H9l-6-6z"/><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.7l1.3-2h5l1.3 2h1.7A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"/><circle cx="12" cy="12.5" r="3.6"/></svg>',
  scissors: '<svg viewBox="0 0 24 24"><circle cx="6.5" cy="7" r="2.6"/><circle cx="6.5" cy="17" r="2.6"/><path d="M8.6 8.6 20 17M8.6 15.4 20 7"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  wand: '<svg viewBox="0 0 24 24"><path d="M5 19 15.5 8.5M13.5 6.5l4 4"/><path d="M18 3v3M16.5 4.5h3M7 4v2M6 5h2M19 14v2M18 15h2"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 7 5 11l4 4"/><path d="M5 11h9a5 5 0 0 1 0 10h-2"/></svg>',
  rotate: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v4h4"/></svg>',
  flip: '<svg viewBox="0 0 24 24"><path d="M12 3v18"/><path d="M9 7 4 17h5zM15 7l5 10h-5z"/></svg>',
  grid: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  switch: '<svg viewBox="0 0 24 24"><path d="M4 9a8 8 0 0 1 14.5-3M20 15a8 8 0 0 1-14.5 3"/><path d="M19 3v3.5h-3.5M5 21v-3.5h3.5"/></svg>',
  folderPlus: '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10.5v5M9.5 13h5"/></svg>',
};

const icon = (name, cls) => h('span', { class: 'icon ' + (cls || ''), html: ICON[name] });

// ---------- state ----------

const state = {
  items: [],
  albums: [],
  settings: { autoLock: 0, keys: {} },
  tab: 'library',
  album: null,          // album view: {kind:'smart'|'user', id, name}
  selecting: false,
  selected: new Set(),
  hiddenAt: 0,
  suspendLock: 0,
  showingKey: false,  // a Recovery Key is on screen: leaving to save it must not lock
};

const thumbURLs = new Map();
let thumbObserver = null;

const standalone = () =>
  window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

// ---------- formatting ----------

const fmtMonth = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const fmtDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function fmtBytes(n) {
  if (!n) return '0 MB';
  const u = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i < 2 ? Math.round(n) : n.toFixed(n < 10 ? 1 : 0)) + ' ' + u[i];
}

function fmtDuration(s) {
  if (!s || !isFinite(s)) return '';
  s = Math.round(s);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

const when = (m) => m.taken || m.added;

// ---------- toast, sheets, confirm ----------

function toast(msg) {
  const t = h('div', { class: 'toast', role: 'status', text: msg });
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, 2600);
}

const openSheets = new Set();
const lockHooks = new Set(); // full-screen tools (camera, editor) that must close and drop decrypted data on lock
const onLock = (fn) => { lockHooks.add(fn); return () => lockHooks.delete(fn); };

function sheet(content, opts = {}) {
  const backdrop = h('div', { class: 'backdrop' });
  const panel = h('div', { class: 'sheet' + (opts.tall ? ' tall' : ''), role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'grabber' }), content);
  const wrap = h('div', { class: 'sheet-wrap' }, backdrop, panel);
  document.body.append(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    openSheets.delete(close);
    wrap.classList.remove('open');
    setTimeout(() => wrap.remove(), 320);
    if (opts.onClose) opts.onClose();
  };
  openSheets.add(close);
  if (!opts.locked) backdrop.addEventListener('click', close);
  return close;
}

function confirmSheet({ title, message, action, destructive, cancel = 'Cancel' }) {
  return new Promise((resolve) => {
    let answered = false;
    const finish = (v) => { if (!answered) { answered = true; resolve(v); } close(); };
    const close = sheet(
      h('div', { class: 'sheet-body center' },
        h('h3', { text: title }),
        message ? h('p', { class: 'muted', text: message }) : null,
        h('button', { class: 'btn ' + (destructive ? 'danger' : 'primary'), text: action, onclick: () => finish(true) }),
        h('button', { class: 'btn ghost', text: cancel, onclick: () => finish(false) })),
      { onClose: () => { if (!answered) { answered = true; resolve(false); } } });
  });
}

function progressSheet(title) {
  const bar = h('div', { class: 'bar-fill' });
  const label = h('p', { class: 'muted small', text: '' });
  const close = sheet(h('div', { class: 'sheet-body center' },
    h('h3', { text: title }), h('div', { class: 'bar' }, bar), label), { locked: true });
  return {
    set(fraction, text) {
      bar.style.width = Math.round(Math.max(0, Math.min(1, fraction)) * 100) + '%';
      if (text !== undefined) label.textContent = text;
    },
    close,
  };
}

// ---------- lockout after wrong PINs ----------

const FAILS = 'sanctum.fails';
const UNTIL = 'sanctum.until';

function lockoutRemaining() {
  return Math.max(0, Number(localStorage.getItem(UNTIL) || 0) - Date.now());
}

function noteFailure() {
  const fails = Number(localStorage.getItem(FAILS) || 0) + 1;
  localStorage.setItem(FAILS, String(fails));
  if (fails >= 5) {
    const wait = Math.min(15 * 60, 30 * 2 ** (fails - 5)) * 1000;
    localStorage.setItem(UNTIL, String(Date.now() + wait));
  }
}

function clearFailures() {
  localStorage.removeItem(FAILS);
  localStorage.removeItem(UNTIL);
}

const isWeakPin = (pin) => /^(\d)\1{5}$/.test(pin) || pin === '123456' || pin === '654321';
const WEAK_PIN_MSG = 'That PIN is too easy to guess. Try another.';

// ---------- PIN pad ----------

function pinPad({ title, subtitle, onComplete, footer }) {
  let pin = '';
  let busy = false;
  const dots = h('div', { class: 'dots' }, ...Array.from({ length: 6 }, () => h('i')));
  const sub = h('p', { class: 'pin-sub', text: subtitle || '' });
  const paint = () => [...dots.children].forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const api = {
    reset(msg) {
      pin = '';
      busy = false;
      paint();
      if (msg !== undefined) sub.textContent = msg;
    },
    shake(msg) {
      dots.classList.remove('shake');
      void dots.offsetWidth;
      dots.classList.add('shake');
      api.reset(msg);
    },
    busy(on) { busy = on; dots.classList.toggle('busy', on); },
  };
  const press = (d) => {
    if (busy) return;
    if (d === 'del') pin = pin.slice(0, -1);
    else if (pin.length < 6) pin += d;
    paint();
    if (pin.length === 6) {
      busy = true;
      const value = pin;
      setTimeout(() => onComplete(value, api), 120);
    }
  };
  const key = (d, letters) => h('button', { class: 'key', 'aria-label': d, onclick: () => press(d) },
    h('span', { class: 'k-num', text: d }), h('span', { class: 'k-let', text: letters || '' }));
  const keys = h('div', { class: 'keypad' },
    key('1', ''), key('2', 'ABC'), key('3', 'DEF'),
    key('4', 'GHI'), key('5', 'JKL'), key('6', 'MNO'),
    key('7', 'PQRS'), key('8', 'TUV'), key('9', 'WXYZ'),
    h('span'), key('0', ''),
    h('button', { class: 'key fn', 'aria-label': 'Delete', onclick: () => press('del') }, icon('del')));
  const onKey = (e) => {
    if (!document.body.contains(keys)) { document.removeEventListener('keydown', onKey); return; }
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
  };
  document.addEventListener('keydown', onKey);
  const view = h('div', { class: 'pin' },
    h('div', { class: 'brand-mark small', html: ICON.mark }),
    h('h2', { class: 'pin-title', text: title }), sub, dots, keys, footer || null);
  return { view, api };
}

function screen(...kids) {
  app.replaceChildren(h('main', { class: 'screen' }, ...kids));
}

// ---------- onboarding ----------

function renderWelcome() {
  const installCard = standalone() ? null : h('div', { class: 'card hint' },
    h('h4', { text: 'First, put Sanctum on your Home Screen' }),
    h('p', { class: 'muted small' },
      'Tap the Share button in Safari, then “Add to Home Screen”. Open Sanctum from there and set it up inside the app. ',
      'The Home Screen app keeps its own private storage, which iOS protects from automatic cleanup.'));
  screen(h('div', { class: 'welcome' },
    h('div', { class: 'brand-mark', html: ICON.mark }),
    h('h1', { class: 'display', text: 'Sanctum' }),
    h('p', { class: 'lede', text: 'Your private photos and videos, sealed on this iPhone. No account, no cloud, no one else.' }),
    h('ul', { class: 'promises' },
      h('li', null, h('b', { text: 'Encrypted on device. ' }), 'Every photo is locked with a key only your PIN, Face ID or Recovery Key can open.'),
      h('li', null, h('b', { text: 'Never uploaded. ' }), 'Nothing leaves this phone unless you share it.'),
      h('li', null, h('b', { text: 'Never locked out. ' }), 'Forget your PIN? Your Recovery Key gets you back in.')),
    installCard,
    h('button', { class: 'btn primary wide', text: standalone() ? 'Create my vault' : 'Set up here anyway', onclick: renderCreatePin })));
}

function renderCreatePin() {
  let first = null;
  const { view } = pinPad({
    title: 'Create a PIN',
    subtitle: 'Six digits. You will use it to open Sanctum.',
    onComplete: async (pin, api) => {
      if (!first) {
        if (isWeakPin(pin)) {
          api.shake(WEAK_PIN_MSG);
          return;
        }
        first = pin;
        document.querySelector('.pin-title').textContent = 'Enter it again';
        api.reset('So we know you have it.');
        return;
      }
      if (pin !== first) {
        first = null;
        document.querySelector('.pin-title').textContent = 'Create a PIN';
        api.shake('Those did not match. Start again.');
        return;
      }
      api.busy(true);
      try {
        const recoveryKey = await V.createVault(pin);
        await afterUnlock();
        V.askPersist();
        renderRecovery(recoveryKey, () => renderFaceIdOffer());
      } catch (e) {
        api.shake('Could not create the vault: ' + e.message);
      }
    },
  });
  screen(view);
}

function renderRecovery(key, next) {
  const typed = h('input', {
    class: 'field mono', placeholder: 'First four characters', maxlength: '4', autocapitalize: 'characters',
    autocomplete: 'off', spellcheck: 'false', inputmode: 'text',
  });
  const go = h('button', { class: 'btn primary wide', text: 'I have saved it', disabled: true });
  typed.addEventListener('input', () => {
    go.disabled = V.normalizeRecoveryKey(typed.value) !== key.slice(0, 4);
  });
  state.showingKey = true;
  go.addEventListener('click', () => { state.showingKey = false; next(); });
  screen(h('div', { class: 'stack' },
    h('div', { class: 'brand-mark small', html: ICON.mark }),
    h('h2', { text: 'Your Recovery Key' }),
    h('p', { class: 'muted', text: 'If you ever forget your PIN or Face ID stops working, this key opens your vault. It is shown only now. Write it down or save it in your password manager.' }),
    h('div', { class: 'recovery', text: key }),
    h('button', {
      class: 'btn ghost', text: 'Copy', onclick: async () => {
        try { await navigator.clipboard.writeText(key); toast('Copied. Paste it somewhere safe.'); }
        catch { toast('Copy failed. Write it down instead.'); }
      },
    }),
    h('p', { class: 'muted small', text: 'To continue, type its first four characters.' }),
    typed, go));
}

async function renderFaceIdOffer(fromSettings) {
  const supported = await V.passkeySupported();
  if (!supported) {
    if (fromSettings) { toast('Face ID unlock is not available on this device.'); return; }
    finishSetup();
    return;
  }
  screen(h('div', { class: 'stack center' },
    h('div', { class: 'face-glyph' }, icon('face')),
    h('h2', { text: 'Unlock with Face ID?' }),
    h('p', { class: 'muted', text: 'Sanctum makes a passkey that only your face can use. Your PIN and Recovery Key keep working too.' }),
    h('button', {
      class: 'btn primary wide', text: 'Use Face ID', onclick: async (e) => {
        e.target.disabled = true;
        state.suspendLock++;
        try {
          await V.enablePasskey();
          toast('Face ID is on.');
          finishSetup();
        } catch (err) {
          e.target.disabled = false;
          toast(err.name === 'NotAllowedError' ? 'Face ID was cancelled.' : err.message);
        } finally {
          state.suspendLock--;
        }
      },
    }),
    h('button', { class: 'btn ghost', text: 'Not now', onclick: finishSetup })));
}

function finishSetup() {
  renderMain();
}

// ---------- lock screen ----------

function renderLock(message) {
  if (!V.hasPin()) { renderRecoverEntry(true); return; }
  let ticking = null;
  const footer = h('div', { class: 'pin-footer' },
    V.hasPasskey() ? h('button', { class: 'btn ghost', onclick: tryFaceId }, icon('face'), ' Face ID') : null,
    h('button', { class: 'link', text: 'Forgot PIN?', onclick: () => renderRecoverEntry(false) }));
  const { view, api } = pinPad({
    title: 'Sanctum',
    subtitle: message || 'Enter your PIN',
    footer,
    onComplete: async (pin, a) => {
      if (lockoutRemaining() > 0) { a.shake(lockoutText()); return; }
      a.busy(true);
      if (await V.unlockWithPin(pin)) {
        clearFailures();
        await enterVault();
      } else {
        noteFailure();
        a.shake(lockoutRemaining() > 0 ? lockoutText() : 'Wrong PIN. Try again.');
        startTicker();
      }
    },
  });
  function lockoutText() {
    return 'Too many tries. Wait ' + Math.ceil(lockoutRemaining() / 1000) + ' s, or use your Recovery Key.';
  }
  function startTicker() {
    clearInterval(ticking);
    if (lockoutRemaining() <= 0) return;
    ticking = setInterval(() => {
      if (!document.body.contains(view)) { clearInterval(ticking); return; }
      if (lockoutRemaining() <= 0) { clearInterval(ticking); api.reset('Enter your PIN'); }
      else api.reset(lockoutText());
    }, 1000);
  }
  async function tryFaceId() {
    state.suspendLock++;
    try {
      await V.unlockWithPasskey();
      clearFailures();
      await enterVault();
    } catch (err) {
      api.reset(err.name === 'NotAllowedError' ? 'Face ID was cancelled. Enter your PIN.' : 'Face ID did not work. Enter your PIN.');
    } finally {
      state.suspendLock--;
    }
  }
  screen(view);
  startTicker();
}

function renderRecoverEntry(restored = false) {
  restored = restored === true;
  const input = h('textarea', {
    class: 'field mono', rows: '2', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX',
    autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false',
  });
  const err = h('p', { class: 'error', text: '' });
  const go = h('button', {
    class: 'btn primary wide', text: 'Unlock', onclick: async () => {
      go.disabled = true;
      err.textContent = '';
      if (await V.unlockWithRecovery(input.value)) {
        clearFailures();
        await afterUnlock();
        renderNewPinAfterRecovery();
      } else {
        go.disabled = false;
        err.textContent = 'That key does not open this vault. Check each character.';
      }
    },
  });
  screen(h('div', { class: 'stack' },
    restored ? null : h('button', { class: 'link back', onclick: () => renderLock() }, icon('back'), 'Back'),
    h('h2', { text: restored ? 'Open your restored vault' : 'Use your Recovery Key' }),
    h('p', { class: 'muted', text: restored
      ? 'Backups don’t carry your PIN, so nobody can guess their way into one. Enter the Recovery Key you had when this backup was made, then choose a PIN.'
      : 'Enter the 32-character key you saved when you set up Sanctum. Dashes and spaces do not matter.' }),
    input, err, go));
}

function renderNewPinAfterRecovery() {
  let first = null;
  const { view } = pinPad({
    title: 'Choose a new PIN',
    subtitle: 'Your vault is open. Pick a PIN you will remember.',
    onComplete: async (pin, api) => {
      if (!first) {
        if (isWeakPin(pin)) { api.shake(WEAK_PIN_MSG); return; }
        first = pin;
        document.querySelector('.pin-title').textContent = 'Enter it again';
        api.reset('');
        return;
      }
      if (pin !== first) {
        first = null;
        document.querySelector('.pin-title').textContent = 'Choose a new PIN';
        api.shake('Those did not match. Start again.');
        return;
      }
      await V.changePin(pin);
      toast('New PIN saved.');
      renderMain();
      showPendingReminder();
    },
  });
  screen(view);
}

async function afterUnlock() {
  state.items = await V.listItems();
  state.albums = await V.loadRecord('albums', []);
  state.settings = Object.assign({ autoLock: 0, keys: {} }, await V.loadRecord('settings', {}));
}

function showPendingReminder() {
  if (!state.pendingReminder) return;
  const n = state.pendingReminder;
  state.pendingReminder = 0;
  deleteOriginalsSheet(n);
}

async function enterVault() {
  await afterUnlock();
  renderMain();
  showPendingReminder();
}

function doLock() {
  if (!V.isUnlocked()) return;
  V.lock();
  for (const url of thumbURLs.values()) URL.revokeObjectURL(url);
  thumbURLs.clear();
  state.items = [];
  state.albums = [];
  state.selecting = false;
  state.selected.clear();
  for (const fn of [...lockHooks]) { try { fn(); } catch (e) { console.error(e); } }
  for (const close of [...openSheets]) close(); // lets pending waits finish and drop decrypted files
  document.querySelectorAll('.sheet-wrap, .viewer, .editor, .camera').forEach((n) => n.remove());
  renderLock();
}

document.addEventListener('visibilitychange', () => {
  if (!V.isUnlocked()) return;
  if (state.showingKey) return;
  if (document.hidden) {
    state.hiddenAt = Date.now();
    if (state.settings.autoLock === 0 && state.suspendLock === 0) doLock();
  } else if (state.settings.autoLock > 0 && state.suspendLock === 0 &&
    Date.now() - state.hiddenAt > state.settings.autoLock * 60000) {
    doLock();
  }
});

// ---------- main shell ----------

const TABS = [
  ['library', 'Library'],
  ['albums', 'Albums'],
  ['studio', 'Studio'],
  ['settings', 'Settings'],
];

function renderMain() {
  const content = h('div', { class: 'content', id: 'content' });
  const bar = h('nav', { class: 'tabbar' }, ...TABS.map(([id, label]) =>
    h('button', {
      class: 'tab' + (state.tab === id ? ' on' : ''), 'aria-label': label,
      onclick: () => {
        state.tab = id;
        state.album = null;
        state.selecting = false;
        state.selected.clear();
        renderMain();
      },
    }, icon(id), h('span', { text: label }))));
  app.replaceChildren(h('div', { class: 'shell' }, content, bar));
  if (state.tab === 'library') renderLibrary(content);
  else if (state.tab === 'albums') state.album ? renderAlbum(content) : renderAlbums(content);
  else if (state.tab === 'studio') renderStudio(content);
  else renderSettings(content);
}

// ---------- import ----------

function pickFiles(accept, multiple = true, capture = null) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, multiple, capture, class: 'hidden-input' });
    document.body.append(input);
    state.suspendLock++;
    let settled = false;
    const finish = (files) => {
      if (settled) return;
      settled = true;
      setTimeout(() => state.suspendLock--, 1500);
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => finish([...input.files]));
    input.addEventListener('cancel', () => finish([]));
    input.click();
  });
}

function canvasThumb(source, w, h0) {
  const max = 480;
  const scale = Math.min(1, max / Math.max(w, h0));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h0 * scale));
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return new Promise((resolve) => c.toBlob((b) => resolve(b), 'image/jpeg', 0.82));
}

async function imageInfo(file) {
  try {
    const bmp = await createImageBitmap(file);
    const out = { w: bmp.width, h: bmp.height, thumb: await canvasThumb(bmp, bmp.width, bmp.height) };
    bmp.close && bmp.close();
    return out;
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = url;
      });
      return { w: img.naturalWidth, h: img.naturalHeight, thumb: await canvasThumb(img, img.naturalWidth, img.naturalHeight) };
    } catch {
      return { w: 0, h: 0, thumb: null };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function videoInfo(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    let finished = false;
    const finish = (out) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      resolve(out);
    };
    const timer = setTimeout(() => finish({ w: v.videoWidth, h: v.videoHeight, dur: v.duration, thumb: null }), 6000);
    v.addEventListener('loadedmetadata', () => {
      const t = isFinite(v.duration) ? Math.min(0.5, v.duration / 2) : 0.1;
      try { v.currentTime = t; } catch { /* ignore */ }
    });
    v.addEventListener('seeked', async () => {
      try {
        finish({ w: v.videoWidth, h: v.videoHeight, dur: v.duration, thumb: await canvasThumb(v, v.videoWidth, v.videoHeight) });
      } catch {
        finish({ w: v.videoWidth, h: v.videoHeight, dur: v.duration, thumb: null });
      }
    });
    v.addEventListener('error', () => finish({ w: 0, h: 0, dur: 0, thumb: null }));
    v.src = url;
    v.load();
  });
}

async function storeFile(file, extra = {}) {
  const isVideo = (file.type || '').startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(file.name);
  const info = isVideo ? await videoInfo(file) : await imageInfo(file);
  const meta = {
    name: file.name || (isVideo ? 'Video' : 'Photo'),
    mime: file.type || (isVideo ? 'video/quicktime' : 'image/jpeg'),
    kind: isVideo ? 'video' : 'image',
    size: file.size,
    w: info.w || 0,
    h: info.h || 0,
    dur: isVideo ? info.dur || 0 : 0,
    taken: file.lastModified || Date.now(),
    added: Date.now(),
    fav: false,
    albums: [],
    ...extra,
  };
  const saved = await V.addItem(file, meta, info.thumb);
  state.items.push(saved);
  return saved;
}

async function importFlow(targetAlbum) {
  const files = await pickFiles('image/*,video/*');
  if (!files.length) return;
  const p = progressSheet('Sealing into Sanctum');
  let ok = 0;
  const failed = [];
  state.suspendLock++; // finish sealing even if the phone is put down mid-import
  try {
  for (let i = 0; i < files.length; i++) {
    p.set(i / files.length, `${i + 1} of ${files.length}`);
    try {
      await storeFile(files[i], targetAlbum ? { albums: [targetAlbum] } : {});
      ok++;
    } catch (e) {
      failed.push(files[i].name + ': ' + (e && e.message ? e.message : 'could not be saved'));
      console.error('import failed', files[i].name, e);
    }
  }
  } finally {
    state.suspendLock--;
  }
  p.set(1, 'Done');
  p.close();
  if (!V.isUnlocked()) return;
  if (document.hidden && state.settings.autoLock === 0) { state.pendingReminder = ok; doLock(); return; }
  renderMain();
  if (ok) deleteOriginalsSheet(ok);
  if (failed.length) toast(failed.length + ' could not be saved. Storage may be full.');
}

// ---------- private camera & editor ----------

// Saves may finish while the phone is put down; once the last one is done, lock if the user left.
async function held(fn) {
  state.suspendLock++;
  try { return await fn(); } finally {
    state.suspendLock--;
    setTimeout(lockIfLeft, 250); // short grace so a save-then-replace pair counts as one
  }
}

function lockIfLeft() {
  if (state.suspendLock === 0 && V.isUnlocked() && document.hidden && !state.showingKey && state.settings.autoLock === 0) doLock();
}

const storeHeld = (file, extra) => held(() => storeFile(file, extra));

const removeQuiet = (m) => held(async () => {
  await V.deleteItem(m);
  const url = thumbURLs.get(m.id);
  if (url) { URL.revokeObjectURL(url); thumbURLs.delete(m.id); }
  state.items = state.items.filter((x) => x.id !== m.id);
});

function cameraFlow() {
  openCamera({
    h, icon, toast, onLock, state,
    pickFiles,
    storeFile: storeHeld,
    onDone: (count) => { if (V.isUnlocked()) { renderMain(); if (count) toast(`${count} sealed. They never touched your Camera Roll.`); } },
  });
}

function reopenAfterSave(saved) {
  if (!V.isUnlocked()) return;
  renderMain();
  if (!saved) return;
  const source = state.tab === 'albums' && state.album ? albumItems(state.album) : state.items;
  const sorted = sortedNewestFirst(source);
  const i = sorted.findIndex((x) => x.id === saved.id);
  if (i >= 0) openViewer(sorted, i);
}

function trimFlow(m) {
  openTrimmer(m, {
    V, h, icon, toast, sheet, confirmSheet, progressSheet, onLock,
    storeFile: storeHeld,
    removeItem: removeQuiet,
    onDone: reopenAfterSave,
  });
}

function editFlow(m) {
  openEditor(m, {
    V, h, icon, toast, sheet, confirmSheet, progressSheet, onLock,
    settings: () => state.settings,
    storeFile: storeHeld,
    removeItem: removeQuiet,
    onDone: (saved) => {
      if (!V.isUnlocked()) return;
      renderMain();
      if (saved) {
        // reopen where the photo came from: the album being browsed, or the whole library
        const source = state.tab === 'albums' && state.album ? albumItems(state.album) : state.items;
        const sorted = sortedNewestFirst(source);
        const i = sorted.findIndex((x) => x.id === saved.id);
        if (i >= 0) openViewer(sorted, i);
      }
    },
  });
}

function deleteOriginalsSheet(count) {
  const close = sheet(h('div', { class: 'sheet-body' },
    h('div', { class: 'seal-ok' }, icon('check')),
    h('h3', { class: 'center', text: `${count} ${count === 1 ? 'item is' : 'items are'} sealed in Sanctum` }),
    h('p', { class: 'muted center', text: 'Now remove the originals from Photos so they live only here.' }),
    h('ol', { class: 'steps' },
      h('li', null, 'Open ', h('b', { text: 'Photos' }), ', tap ', h('b', { text: 'Select' }), ', tap the ones you just imported, then the trash can.'),
      h('li', null, 'Photos keeps deleted items for 30 days. To erase them now: ', h('b', { text: 'Albums → Recently Deleted → Select → Delete All' }), '.')),
    h('a', { class: 'btn primary wide', href: 'photos-redirect://', text: 'Open Photos' }),
    h('button', { class: 'btn ghost', text: 'Later', onclick: () => close() })));
}

// ---------- thumbnails ----------

function observeThumbs(root) {
  if (thumbObserver) thumbObserver.disconnect();
  thumbObserver = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      thumbObserver.unobserve(e.target);
      loadThumb(e.target);
    }
  }, { root: null, rootMargin: '600px 0px' });
  root.querySelectorAll('.tile[data-id]').forEach((t) => thumbObserver.observe(t));
}

async function loadThumb(tile) {
  const id = tile.dataset.id;
  let url = thumbURLs.get(id);
  if (!url) {
    try {
      const blob = await V.thumbBlob(id);
      if (!blob || !V.isUnlocked()) return;
      url = URL.createObjectURL(blob);
      thumbURLs.set(id, url);
    } catch {
      return;
    }
  }
  const img = tile.querySelector('img');
  if (img) {
    img.src = url;
    img.onload = () => tile.classList.add('ready');
  }
}

// ---------- grid ----------

function sortedNewestFirst(list) {
  return [...list].sort((a, b) => when(b) - when(a));
}

function grid(list, { emptyTitle, emptyText, onEmptyAction, emptyAction } = {}) {
  if (!list.length) {
    return h('div', { class: 'empty' },
      h('div', { class: 'brand-mark faint', html: ICON.mark }),
      h('h3', { text: emptyTitle || 'Nothing here yet' }),
      h('p', { class: 'muted', text: emptyText || '' }),
      onEmptyAction ? h('button', { class: 'btn primary', text: emptyAction, onclick: onEmptyAction }) : null);
  }
  const sorted = sortedNewestFirst(list);
  const wrap = h('div', { class: 'grid-wrap' });
  let currentMonth = null;
  let section = null;
  sorted.forEach((m, index) => {
    const month = fmtMonth.format(new Date(when(m)));
    if (month !== currentMonth) {
      currentMonth = month;
      wrap.append(h('h4', { class: 'month', text: month }));
      section = h('div', { class: 'grid' });
      wrap.append(section);
    }
    const tile = h('button', {
      class: 'tile' + (state.selected.has(m.id) ? ' picked' : ''), 'data-id': m.id,
      'aria-label': (m.kind === 'video' ? 'Video' : 'Photo') + ', ' + fmtDate.format(new Date(when(m))),
      onclick: () => {
        if (state.selecting) {
          if (state.selected.has(m.id)) state.selected.delete(m.id);
          else state.selected.add(m.id);
          tile.classList.toggle('picked');
          updateSelectBar();
        } else {
          openViewer(sorted, index);
        }
      },
    },
    h('img', { alt: '', draggable: 'false' }),
    m.kind === 'video' ? h('span', { class: 'badge' }, icon('play', 'tiny'), fmtDuration(m.dur)) : null,
    m.fav ? h('span', { class: 'fav' }, icon('heart', 'tiny')) : null,
    h('span', { class: 'check' }, icon('check', 'tiny')));
    section.append(tile);
  });
  requestAnimationFrame(() => observeThumbs(wrap));
  return wrap;
}

function selectBar(list, { inAlbum } = {}) {
  const bar = h('div', { class: 'selectbar', id: 'selectbar' },
    h('button', { class: 'iconbtn', 'aria-label': 'Share', onclick: () => shareItems(pickedItems()) }, icon('share')),
    h('button', { class: 'iconbtn', 'aria-label': 'Favorite', onclick: () => favoriteItems(pickedItems()) }, icon('heart')),
    h('button', { class: 'iconbtn', 'aria-label': 'Add to album', onclick: () => addToAlbumSheet(pickedItems()) }, icon('folderPlus')),
    inAlbum ? h('button', { class: 'pill', text: 'Remove', onclick: () => removeFromAlbum(pickedItems(), inAlbum) }) : null,
    h('span', { class: 'sel-count', id: 'selcount', text: 'Select items' }),
    h('button', { class: 'iconbtn danger', 'aria-label': 'Delete', onclick: () => deleteItems(pickedItems()) }, icon('trash')));
  return bar;
}

function pickedItems() {
  return state.items.filter((m) => state.selected.has(m.id));
}

function updateSelectBar() {
  const c = document.getElementById('selcount');
  if (c) c.textContent = state.selected.size ? `${state.selected.size} selected` : 'Select items';
}

function header(title, subtitle, actions) {
  return h('header', { class: 'large-head' },
    h('div', null, h('h1', { text: title }), subtitle ? h('p', { class: 'muted small', text: subtitle }) : null),
    h('div', { class: 'head-actions' }, ...(actions || [])));
}

function selectToggle() {
  return h('button', {
    class: 'pill', text: state.selecting ? 'Done' : 'Select', onclick: () => {
      state.selecting = !state.selecting;
      state.selected.clear();
      renderMain();
    },
  });
}

function countLabel(list) {
  const photos = list.filter((m) => m.kind !== 'video').length;
  const videos = list.length - photos;
  const parts = [];
  if (photos) parts.push(`${photos} ${photos === 1 ? 'photo' : 'photos'}`);
  if (videos) parts.push(`${videos} ${videos === 1 ? 'video' : 'videos'}`);
  return parts.join(' · ') || 'Empty';
}

function renderLibrary(content) {
  const list = state.items;
  content.append(
    header('Library', countLabel(list), [
      list.length ? selectToggle() : null,
      h('button', { class: 'roundbtn ghost', 'aria-label': 'Private camera', onclick: () => cameraFlow() }, icon('camera')),
      h('button', { class: 'roundbtn', 'aria-label': 'Import', onclick: () => importFlow() }, icon('plus')),
    ]),
    grid(list, {
      emptyTitle: 'Your sanctum is empty',
      emptyText: 'Import photos and videos from your library. They are encrypted the moment they arrive.',
      emptyAction: 'Import from Photos',
      onEmptyAction: () => importFlow(),
    }));
  if (state.selecting) content.append(selectBar(list));
}

// ---------- albums ----------

const SMART = [
  { id: 'fav', name: 'Favorites', test: (m) => m.fav },
  { id: 'videos', name: 'Videos', test: (m) => m.kind === 'video' },
  { id: 'photos', name: 'Photos', test: (m) => m.kind !== 'video' },
  { id: 'studio', name: 'Studio', test: (m) => m.source === 'studio' },
  { id: 'camera', name: 'Taken in Sanctum', test: (m) => m.source === 'camera' },
  { id: 'edited', name: 'Edited', test: (m) => !!m.editedFrom },
];

function albumItems(album) {
  if (album.kind === 'smart') return state.items.filter(SMART.find((s) => s.id === album.id).test);
  return state.items.filter((m) => (m.albums || []).includes(album.id));
}

function albumCard(album, list) {
  const cover = sortedNewestFirst(list)[0];
  const tile = h('button', {
    class: 'album-card', onclick: () => {
      state.album = album;
      state.selecting = false;
      state.selected.clear();
      renderMain();
    },
  },
  h('div', { class: 'album-cover tile' + (cover ? '' : ' blank'), 'data-id': cover ? cover.id : null },
    cover ? h('img', { alt: '' }) : h('div', { class: 'brand-mark faint', html: ICON.mark })),
  h('div', { class: 'album-name', text: album.name }),
  h('div', { class: 'muted small', text: String(list.length) }));
  return tile;
}

function renderAlbums(content) {
  const smart = SMART.map((s) => albumCard({ kind: 'smart', id: s.id, name: s.name }, albumItems({ kind: 'smart', id: s.id })));
  const mine = state.albums.map((a) => albumCard({ kind: 'user', id: a.id, name: a.name }, albumItems({ kind: 'user', id: a.id })));
  content.append(
    header('Albums', null, [h('button', { class: 'roundbtn', 'aria-label': 'New album', onclick: () => newAlbumSheet() }, icon('plus'))]),
    h('h4', { class: 'month', text: 'Collections' }),
    h('div', { class: 'albums' }, ...smart),
    h('h4', { class: 'month', text: 'My Albums' }),
    mine.length ? h('div', { class: 'albums' }, ...mine) : h('p', { class: 'muted pad', text: 'Make an album to keep things together. Tap + above.' }));
  requestAnimationFrame(() => observeThumbs(content));
}

function renderAlbum(content) {
  const album = state.album;
  const list = albumItems(album);
  const back = h('button', { class: 'link back', onclick: () => { state.album = null; state.selecting = false; state.selected.clear(); renderMain(); } }, icon('back'), 'Albums');
  const actions = [list.length ? selectToggle() : null];
  if (album.kind === 'user') {
    actions.push(h('button', { class: 'roundbtn', 'aria-label': 'Import into album', onclick: () => importFlow(album.id) }, icon('plus')));
  }
  content.append(back, header(album.name, countLabel(list), actions));
  if (album.kind === 'user') {
    content.append(h('div', { class: 'album-tools' },
      h('button', { class: 'link', text: 'Rename', onclick: () => renameAlbum(album) }),
      h('button', { class: 'link danger', text: 'Delete album', onclick: () => deleteAlbum(album) })));
  }
  content.append(grid(list, {
    emptyTitle: 'This album is empty',
    emptyText: album.kind === 'user' ? 'Tap + to import, or select items in your Library and add them here.' : '',
  }));
  if (state.selecting) content.append(selectBar(list, { inAlbum: album.kind === 'user' ? album.id : null }));
}

function textSheet({ title, placeholder, value, action }) {
  return new Promise((resolve) => {
    const input = h('input', { class: 'field', placeholder, value: value || '', maxlength: '60' });
    let answered = false;
    const close = sheet(h('div', { class: 'sheet-body' },
      h('h3', { text: title }), input,
      h('button', {
        class: 'btn primary wide', text: action, onclick: () => {
          const v = input.value.trim();
          if (!v) return;
          answered = true;
          resolve(v);
          close();
        },
      })), { onClose: () => { if (!answered) resolve(null); } });
    setTimeout(() => input.focus(), 350);
  });
}

async function newAlbumSheet(thenAdd) {
  const name = await textSheet({ title: 'New album', placeholder: 'Album name', action: 'Create' });
  if (!name) return null;
  const album = { id: V.newId(), name, created: Date.now() };
  state.albums.push(album);
  await V.saveRecord('albums', state.albums);
  if (thenAdd) await addToAlbum(thenAdd, album.id);
  renderMain();
  return album;
}

async function renameAlbum(album) {
  const name = await textSheet({ title: 'Rename album', placeholder: 'Album name', value: album.name, action: 'Save' });
  if (!name) return;
  const a = state.albums.find((x) => x.id === album.id);
  a.name = name;
  state.album = { ...album, name };
  await V.saveRecord('albums', state.albums);
  renderMain();
}

async function deleteAlbum(album) {
  const yes = await confirmSheet({
    title: `Delete “${album.name}”?`,
    message: 'The photos and videos stay in your Library. Only the album goes.',
    action: 'Delete album', destructive: true,
  });
  if (!yes) return;
  state.albums = state.albums.filter((a) => a.id !== album.id);
  for (const m of state.items) {
    if ((m.albums || []).includes(album.id)) {
      m.albums = m.albums.filter((x) => x !== album.id);
      await V.updateItem(m);
    }
  }
  await V.saveRecord('albums', state.albums);
  state.album = null;
  renderMain();
}

function addToAlbumSheet(items) {
  if (!items.length) { toast('Select something first.'); return; }
  const close = sheet(h('div', { class: 'sheet-body' },
    h('h3', { text: `Add ${items.length} to album` }),
    h('div', { class: 'list' },
      h('button', { class: 'row', onclick: () => { close(); newAlbumSheet(items); } }, icon('plus'), h('span', { text: 'New album…' })),
      ...state.albums.map((a) => h('button', {
        class: 'row', onclick: async () => {
          close();
          await addToAlbum(items, a.id);
          toast(`Added to ${a.name}.`);
          state.selecting = false;
          state.selected.clear();
          renderMain();
        },
      }, icon('albums'), h('span', { text: a.name }))))));
}

async function addToAlbum(items, albumId) {
  for (const m of items) {
    m.albums = m.albums || [];
    if (!m.albums.includes(albumId)) {
      m.albums.push(albumId);
      await V.updateItem(m);
    }
  }
}

async function removeFromAlbum(items, albumId) {
  if (!items.length) return;
  for (const m of items) {
    m.albums = (m.albums || []).filter((x) => x !== albumId);
    await V.updateItem(m);
  }
  state.selecting = false;
  state.selected.clear();
  toast('Removed from album.');
  renderMain();
}

// ---------- item actions ----------

async function favoriteItems(items) {
  if (!items.length) { toast('Select something first.'); return; }
  const makeFav = items.some((m) => !m.fav);
  for (const m of items) {
    m.fav = makeFav;
    await V.updateItem(m);
  }
  state.selecting = false;
  state.selected.clear();
  renderMain();
}

async function deleteItems(items, { fromViewer } = {}) {
  if (!items.length) { toast('Select something first.'); return false; }
  const yes = await confirmSheet({
    title: items.length === 1 ? 'Delete this item?' : `Delete ${items.length} items?`,
    message: 'They are erased from Sanctum for good. This cannot be undone.',
    action: 'Delete', destructive: true,
  });
  if (!yes) return false;
  for (const m of items) {
    await V.deleteItem(m);
    const url = thumbURLs.get(m.id);
    if (url) { URL.revokeObjectURL(url); thumbURLs.delete(m.id); }
  }
  const gone = new Set(items.map((m) => m.id));
  state.items = state.items.filter((m) => !gone.has(m.id));
  state.selecting = false;
  state.selected.clear();
  if (!fromViewer) renderMain();
  return true;
}

async function shareItems(items) {
  if (!items.length) { toast('Select something first.'); return; }
  const p = items.length > 1 || items.some((m) => m.size > 20e6) ? progressSheet('Unsealing') : null;
  try {
    const files = [];
    for (let i = 0; i < items.length; i++) {
      const m = items[i];
      const blob = await V.itemBlob(m, (f) => p && p.set((i + f) / items.length));
      files.push(new File([blob], m.name || 'Sanctum', { type: m.mime }));
    }
    if (p) {
      p.close();
      await shareWhenReady(files, items.length === 1 ? 'Ready to share' : `${items.length} items ready to share`);
    } else {
      await shareFiles(files);
    }
  } catch (e) {
    if (p) p.close();
    if (e.name !== 'AbortError') toast('Could not share: ' + e.message);
  }
}

// iOS only lets a page share right after a tap. When preparing took a while,
// ask for one more tap so the share sheet is allowed to open.
function shareWhenReady(files, title) {
  return new Promise((resolve) => {
    let done = false;
    const close = sheet(h('div', { class: 'sheet-body center' },
      h('div', { class: 'seal-ok' }, icon('check')),
      h('h3', { text: title }),
      h('button', {
        class: 'btn primary wide', text: 'Share', onclick: async () => {
          done = true;
          close();
          try { await shareFiles(files); } catch (e) { if (e.name !== 'AbortError') toast('Could not share: ' + e.message); }
          resolve();
        },
      }),
      h('button', { class: 'btn ghost', text: 'Cancel', onclick: () => close() })),
    { onClose: () => { if (!done) resolve(); } });
  });
}

async function shareFiles(files) {
  state.suspendLock++;
  try {
    if (navigator.canShare && navigator.canShare({ files })) {
      await navigator.share({ files });
    } else {
      for (const f of files) {
        const a = h('a', { href: URL.createObjectURL(f), download: f.name });
        document.body.append(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      }
    }
  } finally {
    setTimeout(() => state.suspendLock--, 1500);
  }
}

// ---------- viewer ----------

function openViewer(list, startIndex) {
  let index = startIndex;
  let currentURL = null;
  let chrome = true;
  let zoom = 1, panX = 0, panY = 0;

  const stage = h('div', { class: 'stage' });
  const title = h('div', { class: 'v-title' });
  const favBtn = h('button', { class: 'iconbtn', 'aria-label': 'Favorite' }, icon('heart'));
  const editBtn = h('button', {
    class: 'iconbtn', 'aria-label': 'Edit', onclick: () => {
      const m = list[index];
      if (!m || m.kind === 'video') return;
      close(true);
      editFlow(m);
    },
  }, icon('edit'));
  const trimBtn = h('button', {
    class: 'iconbtn', 'aria-label': 'Trim', onclick: () => {
      const m = list[index];
      if (!m || m.kind !== 'video') return;
      close(true);
      trimFlow(m);
    },
  }, icon('scissors'));
  const top = h('div', { class: 'v-top' },
    h('button', { class: 'iconbtn', 'aria-label': 'Close', onclick: () => close() }, icon('down')),
    title, h('span', { class: 'v-count' }));
  const bottom = h('div', { class: 'v-bottom' },
    h('button', { class: 'iconbtn', 'aria-label': 'Share', onclick: () => shareItems([list[index]]) }, icon('share')),
    favBtn,
    editBtn,
    trimBtn,
    h('button', { class: 'iconbtn', 'aria-label': 'Info', onclick: () => infoSheet(list[index]) }, icon('info')),
    h('button', {
      class: 'iconbtn', 'aria-label': 'Delete', onclick: async () => {
        const m = list[index];
        if (await deleteItems([m], { fromViewer: true })) {
          list.splice(index, 1);
          if (!list.length) { close(); return; }
          index = Math.min(index, list.length - 1);
          show();
        }
      },
    }, icon('trash')));
  const viewer = h('div', { class: 'viewer', role: 'dialog', 'aria-modal': 'true' }, stage, top, bottom);
  document.body.append(viewer);
  // On lock, drop the decrypted original right away (blob URL, media element, key listener).
  const offLock = onLock(() => {
    if (currentURL) { URL.revokeObjectURL(currentURL); currentURL = null; }
    stage.replaceChildren();
    document.removeEventListener('keydown', onKey);
    viewer.remove();
  });
  requestAnimationFrame(() => viewer.classList.add('open'));

  favBtn.addEventListener('click', async () => {
    const m = list[index];
    m.fav = !m.fav;
    await V.updateItem(m);
    favBtn.classList.toggle('on', m.fav);
  });

  function setChrome(on) {
    chrome = on;
    viewer.classList.toggle('bare', !on);
  }

  function applyZoom(el) {
    el.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  }

  async function show() {
    const m = list[index];
    zoom = 1; panX = 0; panY = 0;
    title.textContent = fmtDate.format(new Date(when(m)));
    top.querySelector('.v-count').textContent = `${index + 1} / ${list.length}`;
    favBtn.classList.toggle('on', !!m.fav);
    editBtn.hidden = m.kind === 'video';
    trimBtn.hidden = m.kind !== 'video';
    if (currentURL) { URL.revokeObjectURL(currentURL); currentURL = null; }
    const thumb = thumbURLs.get(m.id);
    stage.replaceChildren(thumb ? h('img', { class: 'media preview', src: thumb, alt: '' }) : h('div', { class: 'spinner' }));
    const want = m.id;
    try {
      const blob = await V.itemBlob(m);
      if (list[index] !== m || want !== m.id || !document.body.contains(viewer) || !V.isUnlocked()) return;
      currentURL = URL.createObjectURL(blob);
      if (m.kind === 'video') {
        const v = h('video', { class: 'media', src: currentURL, controls: true, playsinline: true, autoplay: true });
        stage.replaceChildren(v);
      } else {
        const img = h('img', { class: 'media', src: currentURL, alt: m.name || '' });
        stage.replaceChildren(img);
      }
    } catch (e) {
      stage.replaceChildren(h('p', { class: 'muted pad', text: 'Could not open this item: ' + e.message }));
    }
  }

  function close(quiet) {
    offLock();
    document.removeEventListener('keydown', onKey);
    if (currentURL) { URL.revokeObjectURL(currentURL); currentURL = null; }
    viewer.classList.remove('open');
    setTimeout(() => viewer.remove(), 250);
    if (quiet !== true) renderMain();
  }

  // gestures: swipe left/right, swipe down to close, tap for chrome, double tap to zoom, drag to pan when zoomed
  let sx = 0, sy = 0, st = 0, dx = 0, dy = 0, moving = false, lastTap = 0, pinchStart = 0, zoomStart = 1;
  stage.addEventListener('touchstart', (e) => {
    if (e.target.tagName === 'VIDEO') {
      // The bottom strip holds the native controls (scrubber, play, volume): leave it alone.
      const r = e.target.getBoundingClientRect();
      if (e.touches[0].clientY > r.bottom - 72) { moving = false; pinchStart = 0; return; }
    }
    if (e.touches.length === 2) {
      pinchStart = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      zoomStart = zoom;
      return;
    }
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    st = Date.now();
    dx = dy = 0;
    moving = true;
  }, { passive: true });
  stage.addEventListener('touchmove', (e) => {
    const media = stage.querySelector('.media');
    if (e.touches.length === 2 && pinchStart && media && media.tagName === 'IMG') {
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      zoom = Math.max(1, Math.min(5, zoomStart * d / pinchStart));
      applyZoom(media);
      e.preventDefault();
      return;
    }
    if (!moving) return;
    const nx = e.touches[0].clientX - sx;
    const ny = e.touches[0].clientY - sy;
    if (zoom > 1 && media) {
      panX += nx - dx;
      panY += ny - dy;
      dx = nx; dy = ny;
      applyZoom(media);
      e.preventDefault();
      return;
    }
    dx = nx; dy = ny;
    if (Math.abs(dy) > Math.abs(dx) && dy > 0) {
      stage.style.transform = `translateY(${dy}px) scale(${1 - Math.min(dy, 400) / 2000})`;
      viewer.style.setProperty('--fade', String(1 - Math.min(dy, 300) / 400));
    } else if (Math.abs(dx) > Math.abs(dy)) {
      stage.style.transform = `translateX(${dx}px)`;
    }
    e.preventDefault();
  }, { passive: false });
  stage.addEventListener('touchend', (e) => {
    if (pinchStart && e.touches.length < 2) {
      pinchStart = 0;
      if (zoom < 1.05) { zoom = 1; panX = panY = 0; const m = stage.querySelector('.media'); if (m) applyZoom(m); }
      moving = false;
      return;
    }
    if (!moving) return;
    moving = false;
    const dt = Date.now() - st;
    stage.style.transition = 'transform .25s ease';
    setTimeout(() => { stage.style.transition = ''; }, 260);
    if (zoom > 1) return;
    if (dy > 110 && Math.abs(dy) > Math.abs(dx)) { close(); return; }
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy)) {
      stage.style.transform = '';
      viewer.style.setProperty('--fade', '1');
      if (dx < 0 && index < list.length - 1) { index++; show(); }
      else if (dx > 0 && index > 0) { index--; show(); }
      return;
    }
    stage.style.transform = '';
    viewer.style.setProperty('--fade', '1');
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && dt < 300) {
      const now = Date.now();
      const media = stage.querySelector('.media');
      if (now - lastTap < 280 && media && media.tagName === 'IMG') {
        zoom = zoom > 1 ? 1 : 2.5;
        panX = panY = 0;
        media.style.transition = 'transform .2s ease';
        applyZoom(media);
        setTimeout(() => { media.style.transition = ''; }, 220);
        lastTap = 0;
      } else {
        lastTap = now;
        if (!(e.target.tagName === 'VIDEO')) setTimeout(() => { if (lastTap === now) setChrome(!chrome); }, 290);
      }
    }
  });

  const onKey = (e) => {
    if (!document.body.contains(viewer)) { document.removeEventListener('keydown', onKey); return; }
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowRight' && index < list.length - 1) { index++; show(); }
    if (e.key === 'ArrowLeft' && index > 0) { index--; show(); }
  };
  document.addEventListener('keydown', onKey);
  show();
}

function infoSheet(m) {
  const albums = (m.albums || []).map((id) => (state.albums.find((a) => a.id === id) || {}).name).filter(Boolean);
  const row = (k, v) => (v ? h('div', { class: 'kv' }, h('span', { class: 'muted', text: k }), h('span', { text: v })) : null);
  sheet(h('div', { class: 'sheet-body' },
    h('h3', { text: m.name || 'Item' }),
    row('Taken', fmtDate.format(new Date(m.taken || m.added))),
    row('Added to Sanctum', fmtDate.format(new Date(m.added))),
    row('Size', fmtBytes(m.size)),
    row('Dimensions', m.w && m.h ? `${m.w} × ${m.h}` : ''),
    row('Length', m.kind === 'video' ? fmtDuration(m.dur) : ''),
    row('Albums', albums.join(', ')),
    m.prompt ? row('Prompt', m.prompt) : null,
    h('p', { class: 'muted small', text: 'Stored encrypted on this device.' })));
}

// ---------- studio ----------

const PROVIDERS = {
  openai: { name: 'OpenAI', model: 'gpt-image-2.6-flare', keyHint: 'sk-…' },
  xai: { name: 'Grok Imagine', model: 'grok-imagine-image-2.0', keyHint: 'xai-…' },
  gemini: { name: 'Gemini', model: 'gemini-3.1-flash-image', keyHint: 'AIza…' },
};

async function generateImage(provider, prompt, model) {
  const key = state.settings.keys[provider];
  if (!key) throw new Error(`Add your ${PROVIDERS[provider].name} key in Settings first.`);
  let res;
  try {
    if (provider === 'openai') {
      res = await fetch('https://api.openai.com/v1/images/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({ model, prompt, size: '1024x1024', n: 1 }),
      });
    } else if (provider === 'xai') {
      res = await fetch('https://api.x.ai/v1/images/generations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({ model, prompt, n: 1, response_format: 'b64_json' }),
      });
    } else {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['IMAGE', 'TEXT'] } }),
      });
    }
  } catch {
    throw new Error(`${PROVIDERS[provider].name} could not be reached from this app. Check your connection; some providers do not accept requests from web apps.`);
  }
  let body = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const msg = body && (body.error && (body.error.message || body.error)) || res.statusText;
    throw new Error(`${PROVIDERS[provider].name}: ${typeof msg === 'string' ? msg : 'request failed'} (${res.status})`);
  }
  let b64data = null;
  if (provider === 'gemini') {
    const parts = (((body.candidates || [])[0] || {}).content || {}).parts || [];
    const p = parts.find((x) => x.inlineData || x.inline_data);
    b64data = p && (p.inlineData || p.inline_data).data;
  } else {
    const d = (body.data || [])[0] || {};
    b64data = d.b64_json || null;
    if (!b64data && d.url) {
      const img = await fetch(d.url);
      return await img.blob();
    }
  }
  if (!b64data) throw new Error('The provider returned no image. Try a different prompt.');
  return new Blob([V.unb64(b64data)], { type: 'image/png' });
}

function renderStudio(content) {
  let provider = Object.keys(PROVIDERS).find((p) => state.settings.keys[p]) || 'openai';
  let resultBlob = null;
  let resultURL = null;
  const seg = h('div', { class: 'segmented' });
  const paintSeg = () => {
    seg.replaceChildren(...Object.entries(PROVIDERS).map(([id, p]) =>
      h('button', { class: id === provider ? 'on' : '', text: p.name, onclick: () => { provider = id; model.value = (state.settings.models || {})[id] || p.model; paintSeg(); keyNote(); } })));
  };
  const prompt = h('textarea', { class: 'field', rows: '4', placeholder: 'Describe an image… “a quiet marble courtyard at dawn, gold light, cinematic”' });
  const model = h('input', { class: 'field small', value: (state.settings.models || {})[provider] || PROVIDERS[provider].model, 'aria-label': 'Model' });
  const note = h('p', { class: 'muted small' });
  const keyNote = () => {
    note.textContent = state.settings.keys[provider]
      ? `Uses your ${PROVIDERS[provider].name} key. Your prompt goes to ${PROVIDERS[provider].name}; the result comes back here.`
      : `No ${PROVIDERS[provider].name} key yet. Add one in Settings → AI Studio keys.`;
  };
  const out = h('div', { class: 'studio-out' });
  const go = h('button', {
    class: 'btn primary wide', text: 'Generate', onclick: async () => {
      if (!prompt.value.trim()) { toast('Write a prompt first.'); return; }
      go.disabled = true;
      go.textContent = 'Creating…';
      out.replaceChildren(h('div', { class: 'spinner' }));
      try {
        resultBlob = await generateImage(provider, prompt.value.trim(), model.value.trim() || PROVIDERS[provider].model);
        if (resultURL) URL.revokeObjectURL(resultURL);
        resultURL = URL.createObjectURL(resultBlob);
        const usedPrompt = prompt.value.trim();
        out.replaceChildren(
          h('img', { class: 'studio-img', src: resultURL, alt: usedPrompt }),
          h('button', {
            class: 'btn primary wide', text: 'Seal into Sanctum', onclick: async (e) => {
              e.target.disabled = true;
              const file = new File([resultBlob], `studio-${Date.now()}.png`, { type: 'image/png' });
              await storeFile(file, { source: 'studio', prompt: usedPrompt, provider });
              e.target.textContent = 'Saved to your Library';
              toast('Saved. Find it in Albums → Studio.');
            },
          }));
      } catch (e) {
        out.replaceChildren(h('p', { class: 'error', text: e.message }));
      } finally {
        go.disabled = false;
        go.textContent = 'Generate';
      }
    },
  });
  paintSeg();
  keyNote();
  content.append(
    header('Studio', 'Make images with your own AI keys'),
    h('div', { class: 'stack pad' }, seg, prompt,
      h('details', { class: 'adv' }, h('summary', { text: 'Model' }), model,
        h('p', { class: 'muted small', text: 'Change this if your provider has a newer image model.' })),
      note, go, out));
}

// ---------- settings ----------

function renderSettings(content) {
  const s = state.settings;
  const group = (title, ...rows) => h('section', { class: 'group' }, h('h4', { class: 'group-title', text: title }), h('div', { class: 'group-body' }, ...rows));
  const row = (label, value, onclick, opts = {}) => h(onclick ? 'button' : 'div', { class: 'srow' + (opts.danger ? ' danger' : ''), onclick },
    h('span', { text: label }), value !== null && value !== undefined ? h('span', { class: 'muted', text: value }) : null);

  const lockLabel = s.autoLock === 0 ? 'Immediately' : `After ${s.autoLock} min`;
  const storage = h('span', { class: 'muted', text: '…' });
  const persisted = h('span', { class: 'muted', text: '…' });
  V.storageInfo().then((info) => {
    storage.textContent = `${fmtBytes(info.usage)} of ~${fmtBytes(info.quota)}`;
    persisted.textContent = info.persisted ? 'Protected' : standalone() ? 'Ask again' : 'Add to Home Screen';
  });

  content.append(
    header('Settings'),
    group('Security',
      row('Change PIN', null, changePinFlow),
      row('Face ID', V.hasPasskey() ? 'On' : 'Off', toggleFaceId),
      row('Lock when I leave', lockLabel, autoLockSheet),
      row('New Recovery Key', null, newRecoveryFlow)),
    group('Storage',
      h('div', { class: 'srow' }, h('span', { text: 'Used on this iPhone' }), storage),
      h('button', {
        class: 'srow', onclick: async () => {
          const ok = await V.askPersist();
          toast(ok ? 'iOS will keep your vault safe from cleanup.' : standalone() ? 'iOS said not yet. Use Sanctum regularly and try again.' : 'Add Sanctum to your Home Screen for protected storage.');
          renderMain();
        },
      }, h('span', { text: 'Cleanup protection' }), persisted),
      row('Back up vault', null, backupFlow),
      row('Restore from backup', null, restoreFlow)),
    group('AI Studio keys',
      ...Object.entries(PROVIDERS).map(([id, p]) =>
        row(p.name, s.keys[id] ? 'Saved' : 'Add', () => keySheet(id)))),
    group('About',
      h('div', { class: 'srow' }, h('span', { text: 'Version' }), h('span', { class: 'muted', text: 'Web ' + VERSION })),
      h('p', { class: 'muted small pad', text: 'Sanctum keeps everything on this device, encrypted with AES-256. Nothing is uploaded. If you delete this app or clear Safari’s website data, the vault is erased, so keep a backup.' })),
    group('',
      row('Lock now', null, doLock),
      row('Erase vault', null, eraseFlow, { danger: true })));
}

function askPin(title, subtitle) {
  return new Promise((resolve) => {
    let answered = false;
    const { view } = pinPad({
      title, subtitle,
      onComplete: async (pin, api) => {
        api.busy(true);
        if (await V.verifyPin(pin)) {
          answered = true;
          close();
          resolve(pin);
        } else {
          api.shake('Wrong PIN.');
        }
      },
    });
    const close = sheet(view, { tall: true, onClose: () => { if (!answered) resolve(null); } });
  });
}

function newPinSheet() {
  return new Promise((resolve) => {
    let first = null;
    let answered = false;
    const { view } = pinPad({
      title: 'New PIN', subtitle: 'Six digits.',
      onComplete: (pin, api) => {
        if (!first) {
          if (isWeakPin(pin)) { api.shake(WEAK_PIN_MSG); return; }
          first = pin; view.querySelector('.pin-title').textContent = 'Enter it again'; api.reset(''); return;
        }
        if (pin !== first) { first = null; view.querySelector('.pin-title').textContent = 'New PIN'; api.shake('Those did not match.'); return; }
        answered = true;
        close();
        resolve(pin);
      },
    });
    const close = sheet(view, { tall: true, onClose: () => { if (!answered) resolve(null); } });
  });
}

async function changePinFlow() {
  if (!(await askPin('Current PIN', 'Confirm it is you.'))) return;
  const pin = await newPinSheet();
  if (!pin) return;
  await V.changePin(pin);
  toast('PIN changed.');
}

async function toggleFaceId() {
  if (V.hasPasskey()) {
    const yes = await confirmSheet({ title: 'Turn off Face ID?', message: 'You will unlock with your PIN instead.', action: 'Turn off' });
    if (!yes) return;
    await V.disablePasskey();
    toast('Face ID is off.');
    renderMain();
    return;
  }
  if (!(await V.passkeySupported())) { toast('Face ID unlock is not available on this device.'); return; }
  if (!(await askPin('Enter your PIN', 'Confirm it is you before adding Face ID.'))) return;
  // Face ID needs a fresh tap, so ask for one after the PIN.
  const go = await confirmSheet({ title: 'Turn on Face ID?', message: 'Your PIN and Recovery Key keep working too.', action: 'Use Face ID' });
  if (!go) return;
  state.suspendLock++;
  try {
    await V.enablePasskey();
    toast('Face ID is on.');
  } catch (err) {
    toast(err.name === 'NotAllowedError' ? 'Face ID was cancelled.' : err.message);
  } finally {
    state.suspendLock--;
  }
  renderMain();
}

function autoLockSheet() {
  const opt = (v, label) => h('button', {
    class: 'row' + (state.settings.autoLock === v ? ' on' : ''), onclick: async () => {
      state.settings.autoLock = v;
      await V.saveRecord('settings', state.settings);
      close();
      renderMain();
    },
  }, h('span', { text: label }), state.settings.autoLock === v ? icon('check') : null);
  const close = sheet(h('div', { class: 'sheet-body' },
    h('h3', { text: 'Lock Sanctum' }),
    h('div', { class: 'list' }, opt(0, 'Immediately when I leave'), opt(1, 'After 1 minute'), opt(5, 'After 5 minutes'))));
}

async function newRecoveryFlow() {
  if (!(await askPin('Enter your PIN', 'Making a new Recovery Key replaces the old one.'))) return;
  const key = await V.newRecoveryKey();
  const close = sheet(h('div', { class: 'sheet-body' },
    h('h3', { text: 'Your new Recovery Key' }),
    h('p', { class: 'muted small', text: 'Your old key no longer works. Save this one somewhere safe.' }),
    h('div', { class: 'recovery', text: key }),
    h('button', { class: 'btn ghost', text: 'Copy', onclick: async () => { try { await navigator.clipboard.writeText(key); toast('Copied.'); } catch { toast('Copy failed.'); } } }),
    h('button', { class: 'btn primary wide', text: 'I have saved it', onclick: () => { state.showingKey = false; close(); } })), { locked: true });
  state.showingKey = true;
}

async function backupFlow() {
  const p = progressSheet('Packing your backup');
  try {
    const blob = await V.exportBackup((f) => p.set(f));
    p.close();
    const stamp = new Date().toISOString().slice(0, 10);
    const file = new File([blob], `Sanctum-backup-${stamp}.sanctum`, { type: 'application/octet-stream' });
    await shareWhenReady([file], 'Backup ready. Choose “Save to Files”: it stays encrypted.');
  } catch (e) {
    p.close();
    if (e.name !== 'AbortError') toast('Backup failed: ' + e.message);
  }
}

async function restoreFlow() {
  if (!(await askPin('Enter your PIN', 'Restoring replaces this vault and its PIN.'))) return;
  const yes = await confirmSheet({
    title: 'Restore from a backup?',
    message: 'Everything in this vault is replaced by the backup. You will unlock it with the Recovery Key you had when the backup was made, then choose a new PIN.',
    action: 'Choose backup', destructive: true,
  });
  if (!yes) return;
  const files = await pickFiles('', false);
  if (!files.length) return;
  const p = progressSheet('Restoring');
  try {
    await V.importBackup(files[0], (f) => p.set(f));
    p.close();
    toast('Restored. Unlock it with that backup’s Recovery Key.');
    renderLock();
  } catch (e) {
    p.close();
    toast(e.message);
    if (V.isUnlocked()) { renderMain(); return; } // nothing was touched
    await V.loadHeader();
    if (!V.hasVault()) renderWelcome();
    else renderLock();
  }
}

function keySheet(id) {
  const p = PROVIDERS[id];
  const input = h('input', { class: 'field mono', type: 'password', placeholder: p.keyHint, autocomplete: 'off', spellcheck: 'false', value: state.settings.keys[id] || '' });
  const close = sheet(h('div', { class: 'sheet-body' },
    h('h3', { text: `${p.name} key` }),
    h('p', { class: 'muted small', text: 'Stored inside your encrypted vault. Sent only to ' + p.name + ' when you generate or use AI Fix.' }),
    input,
    h('button', {
      class: 'btn primary wide', text: 'Save', onclick: async () => {
        const v = input.value.trim();
        if (v) state.settings.keys[id] = v; else delete state.settings.keys[id];
        await V.saveRecord('settings', state.settings);
        close();
        renderMain();
      },
    }),
    state.settings.keys[id] ? h('button', {
      class: 'btn ghost danger', text: 'Remove key', onclick: async () => {
        delete state.settings.keys[id];
        await V.saveRecord('settings', state.settings);
        close();
        renderMain();
      },
    }) : null));
}

async function eraseFlow() {
  const yes = await confirmSheet({
    title: 'Erase everything?',
    message: 'Every photo, video, album and key in Sanctum is destroyed. Backups you saved elsewhere are not touched.',
    action: 'Continue', destructive: true,
  });
  if (!yes) return;
  if (!(await askPin('Enter your PIN to erase', 'This cannot be undone.'))) return;
  await V.eraseEverything();
  clearFailures();
  toast('Sanctum was erased.');
  renderWelcome();
}

// ---------- start ----------

async function start() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  try {
    await V.loadHeader();
  } catch (e) {
    screen(h('div', { class: 'stack center' }, h('h2', { text: 'Storage is not available' }),
      h('p', { class: 'muted', text: 'Sanctum needs on-device storage. Private Browsing turns it off. ' + (e.message || '') })));
    return;
  }
  if (V.hasVault()) renderLock();
  else renderWelcome();
}

start();
