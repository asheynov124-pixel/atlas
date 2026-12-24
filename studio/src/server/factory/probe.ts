import { HttpError } from '../util.js';
import { PROBE_LIMITS, PROBE_MESSAGE, PROBE_SIZE, type Bug, type ProbeReport } from './types.js';

/**
 * The phone-size test. The page shows a version in a 390x844 frame with this script added; it opens
 * the app, measures it, presses its buttons and posts what it saw to the page around it.
 *
 * It shares a window with the app it is testing, which an AI wrote, so the app could forge any of
 * this. That is fine: the report is only ever shown, counted, or handed to the builder as notes, and
 * `readReport` checks it like any other stranger's input.
 *
 * Pressing every button must not cost money or change anything, so the app runs on pretend data: it
 * gets no pass to its real storage or to AI, and its requests to Atlas are answered from memory here.
 * The page that serves it also switches off pop-ups, dialogs and downloads (PROBE_CSP).
 */
export const PROBE_CSP = 'sandbox allow-scripts allow-forms';
export const MAX_PRESSES = 10;
export const WENT_BLANK = 'The screen went blank.';

const SCRIPT = String.raw`function (cfg) {
  var t0 = Date.now(), DEADLINE = 38000, MAX_PRESSES = cfg.presses;
  var out = { blank: false, errors: [], tooWide: [], smallTargets: [], smallText: [], pressed: 0, pressErrors: [], presses: [] };
  var seen = {}, pressing = null, sent = false, loaded = false, ticked = t0, frozen = false;
  // A locked phone stops the clock here. Most of the test then never happened, so nothing is reported.
  function tick() { if (Date.now() - ticked > 5000) frozen = true; ticked = Date.now(); }
  setInterval(tick, 1000);
  // Wrong size means it isn't a phone test, so say nothing rather than something untrue.
  function sized() { return Math.abs(innerWidth - cfg.width) <= 40; }
  function cut(s, n) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n); }
  function add(list, key, item) {
    if (seen[key] || out[list].length >= cfg.items) return;
    seen[key] = 1;
    out[list].push(item);
  }
  function caught(message) {
    var m = cut(message, cfg.chars + 20).replace(/^Uncaught /, '').slice(0, cfg.chars);
    if (pressing) add('pressErrors', 'p' + pressing + m, { what: pressing, error: m });
    else add('errors', 'e' + m, m);
  }
  function send() {
    tick();
    if (sent || frozen || !sized()) return;
    sent = true;
    parent.postMessage({ type: cfg.type, build: cfg.build, report: out }, '*');
  }

  addEventListener('error', function (e) {
    var el = e.target;
    if (el && el !== window && el.tagName) {
      if (navigator.onLine !== false && (el.tagName === 'SCRIPT' || el.tagName === 'LINK')) caught('Part of the app could not be loaded.');
      return;
    }
    // Browsers report this one for ordinary resizing; nothing is wrong.
    if (/^ResizeObserver loop/.test(e.message)) return;
    caught(e.message || 'Script error');
  }, true);
  addEventListener('unhandledrejection', function (e) { caught((e.reason && e.reason.message) || e.reason || 'Something it was waiting for failed.'); });
  // Nothing may take the frame to another page.
  addEventListener('submit', function (e) { e.preventDefault(); }, true);
  addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (a && (a.getAttribute('href') || '').charAt(0) !== '#') e.preventDefault();
  }, true);
  addEventListener('pagehide', function () {
    if (!loaded || sent) return;
    caught('It left the app.');
    send();
  });

  // ——— pretend storage and AI, kept in memory for this one test ———
  var docs = Object.create(null), kv = Object.create(null), n = 0, realFetch = window.fetch;
  function reply(body, status) { return Promise.resolve(new Response(JSON.stringify(body), { status: status || 200, headers: { 'content-type': 'application/json' } })); }
  window.fetch = function (input, init) {
    var url = String((input && input.url) || input), method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    var at = url.indexOf(cfg.base + '/');
    if (at < 0) return method === 'GET' ? realFetch.apply(window, arguments) : reply({});
    var parts = url.slice(at + cfg.base.length + 1).split('?'), path = parts[0].split('/').map(decodeURIComponent), body = {};
    try { body = JSON.parse((init && init.body) || '{}') || {}; } catch (e) {}
    if (path[0] === 'ai') return reply({ text: 'A sample answer for testing.', data: {} });
    if (path[0] === 'kv') {
      if (method === 'GET') return reply({ value: path[1] in kv ? kv[path[1]] : null });
      kv[path[1]] = body.value;
      return reply({ ok: true });
    }
    if (path[0] !== 'db') return reply({ error: 'not found' }, 404);
    var rows = docs[path[1]] = docs[path[1]] || [], row = rows.filter(function (r) { return r.id === path[2]; })[0], now = Date.now();
    if (method === 'POST') {
      row = Object.assign({}, body, { id: 'test' + ++n, created_at: now, updated_at: now });
      rows.unshift(row);
      return reply(row);
    }
    if (path[2] === undefined) {
      var where = {};
      try { where = JSON.parse(new URLSearchParams(parts[1]).get('where') || '{}'); } catch (e) {}
      return reply(rows.filter(function (r) { return Object.keys(where).every(function (k) { return JSON.stringify(r[k]) === JSON.stringify(where[k]); }); }));
    }
    if (method === 'DELETE') { docs[path[1]] = rows.filter(function (r) { return r !== row; }); return reply({ ok: true }); }
    if (!row) return reply({ error: 'not found' }, 404);
    if (method === 'PATCH') Object.assign(row, body, { id: row.id, created_at: row.created_at, updated_at: now });
    return reply(row);
  };
  navigator.sendBeacon = function () { return true; };

  // ——— measuring ———
  function box(el) { return el.getBoundingClientRect(); }
  // Text kept for screen readers is drawn 1 px big, so anything that small counts as not shown.
  function shown(el) {
    var r = box(el);
    if (r.width <= 2 || r.height <= 2) return false;
    return el.checkVisibility ? el.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true }) : getComputedStyle(el).visibility !== 'hidden';
  }
  function name(el) {
    var label = el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || el.title || el.alt || '';
    var kind = /^(BUTTON|SUMMARY)$/.test(el.tagName) || /^(button|tab)$/.test(el.getAttribute('role') || '') ? 'button' : el.tagName === 'A' ? 'link' : /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ? 'box' : '';
    return cut(cut(label, 50) + (kind ? ' ' + kind : ''), 60) || 'part of the screen';
  }
  function clipped(el) {
    for (var p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement)
      if (getComputedStyle(p).overflowX !== 'visible') return true;
    return false;
  }
  function measure() {
    if (!document.body) return;
    var all = document.body.querySelectorAll('*'), i, el, r, W = innerWidth;
    var page = document.scrollingElement || document.documentElement, wide = 0;
    var locked = [document.documentElement, document.body].some(function (x) { return /hidden|clip/.test(getComputedStyle(x).overflowX); });
    var scrolls = !locked && page.scrollWidth > W + 1;
    for (i = 0; i < all.length && i < 5000; i++) {
      el = all[i];
      r = box(el);
      if (r.right <= W + 1 || r.width <= 2 || !shown(el) || clipped(el)) continue;
      // Panels parked off to the side until they are needed are fine, unless they make the page scroll sideways.
      if (!scrolls && r.left >= W - 1) continue;
      var up = el.parentElement;
      if (up && up !== document.body && box(up).right >= r.right - 1) continue;
      wide++;
      add('tooWide', 'w' + name(el), { what: name(el), width: Math.round(Math.max(r.width, r.right)) });
    }
    if (scrolls && !wide) add('tooWide', 'wpage', { what: 'The whole page', width: Math.round(page.scrollWidth) });

    var taps = document.body.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=switch],[role=checkbox],[onclick]');
    for (i = 0; i < taps.length; i++) {
      el = taps[i];
      if (!shown(el) || getComputedStyle(el).pointerEvents === 'none') continue;
      r = box(el);
      var w = r.width, h = r.height;
      // A tick box is as big as the label around it.
      if (el.labels && /^(checkbox|radio|file)$/.test(el.type)) for (var j = 0; j < el.labels.length; j++) { var l = box(el.labels[j]); w = Math.max(w, l.width); h = Math.max(h, l.height); }
      // Links inside a sentence are as tall as the sentence.
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && cut(el.parentElement.textContent, 999).length > cut(el.textContent, 999).length + 10) continue;
      if (w < 43.5 || h < 43.5) add('smallTargets', 't' + name(el), { what: name(el), width: Math.round(w), height: Math.round(h) });
    }

    var walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), node;
    for (i = 0; i < 5000 && (node = walk.nextNode()); i++) {
      var said = cut(node.nodeValue, 50);
      el = node.parentElement;
      if (!said || !el || /^(SCRIPT|STYLE|NOSCRIPT|OPTION)$/.test(el.tagName) || !shown(el)) continue;
      var px = parseFloat(getComputedStyle(el).fontSize);
      if (px < 11.9) add('smallText', 's' + said, { what: said, px: Math.round(px * 10) / 10 });
    }
  }
  function isBlank() {
    if (!document.body) return true;
    if (cut(document.body.innerText, 10)) return false;
    var any = document.body.querySelectorAll('img,svg,canvas,video,input,button,textarea,select');
    for (var i = 0; i < any.length; i++) if (shown(any[i])) return false;
    return true;
  }

  // ——— the test itself: open, wait for it to settle, measure, press, measure again ———
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function late() { return Date.now() - t0 > DEADLINE - 3000; }
  function settle(quiet, most) {
    return new Promise(function (done) {
      var start = Date.now(), last = start, mo = new MutationObserver(function () { last = Date.now(); });
      mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
      (function look() {
        var t = Date.now();
        if (t - last >= quiet || t - start >= most || late()) { mo.disconnect(); done(); } else setTimeout(look, 100);
      })();
    });
  }
  function next(done) {
    var all = document.body.querySelectorAll('button,summary,[role=button],[role=tab],a[href^="#"]');
    for (var i = 0; i < all.length; i++) if (!done['b' + name(all[i])] && !all[i].disabled && shown(all[i])) return all[i];
    return null;
  }
  async function test() {
    loaded = true;
    await settle(1000, 8000);
    // Slow phones can need a little longer for the first screen.
    for (var i = 0; i < 6 && isBlank() && !out.errors.length; i++) await sleep(500);
    out.blank = isBlank();
    // No connection or no time says nothing about the app.
    if (out.blank && !out.errors.length && (late() || navigator.onLine === false)) return;
    measure();
    var done = {}, el;
    while (!out.blank && out.pressed < MAX_PRESSES && !late() && (el = next(done))) {
      pressing = name(el);
      done['b' + pressing] = 1;
      out.pressed++;
      out.presses.push(pressing);
      try { el.click(); } catch (e) { caught(e && e.message); }
      await settle(350, 1500);
      if (isBlank()) { caught(cfg.wentBlank); break; }
      measure();
    }
    pressing = null;
    // Out of time with buttons still to press: that is not a finished test.
    if (!out.blank && out.pressed < MAX_PRESSES && late() && next(done)) return;
    send();
  }
  addEventListener('load', function () { setTimeout(function () { test().catch(function () {}); }, 0); });
}`;

export function probeScript(projectId: string, build: number): string {
  const cfg = { type: PROBE_MESSAGE, build, base: `/api/app-runtime/${projectId}`, width: PROBE_SIZE.width, items: PROBE_LIMITS.items, chars: PROBE_LIMITS.textChars, presses: MAX_PRESSES, wentBlank: WENT_BLANK };
  return `<script>(${SCRIPT})(${JSON.stringify(cfg).replace(/</g, '\\u003c')})</script>`;
}

// ——— reading a report ———

const bad = () => new HttpError(400, 'That phone test report couldn’t be read.');
const text = (v: unknown) => {
  if (typeof v !== 'string') throw bad();
  // Control and direction-changing characters could make the text read as something else.
  return v.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, PROBE_LIMITS.textChars);
};
const num = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw bad();
  return Math.min(100_000, Math.round(v * 10) / 10);
};
const rows = <T>(v: unknown, f: (x: any) => T): T[] => {
  if (!Array.isArray(v)) throw bad();
  return v.slice(0, PROBE_LIMITS.items).map((x) => {
    if (x === null || x === undefined) throw bad();
    return f(x);
  });
};

/** Keeps only the expected fields, cut to size. Anything of the wrong shape is refused. */
export function readReport(raw: any): ProbeReport {
  if (!raw || typeof raw !== 'object' || typeof raw.blank !== 'boolean') throw bad();
  return {
    blank: raw.blank,
    errors: rows(raw.errors, text),
    tooWide: rows(raw.tooWide, (x) => ({ what: text(x.what), width: num(x.width) })),
    smallTargets: rows(raw.smallTargets, (x) => ({ what: text(x.what), width: num(x.width), height: num(x.height) })),
    smallText: rows(raw.smallText, (x) => ({ what: text(x.what), px: num(x.px) })),
    pressed: Math.round(num(raw.pressed)),
    pressErrors: rows(raw.pressErrors, (x) => ({ what: text(x.what), error: text(x.error) })),
    ...(raw.presses !== undefined && { presses: rows(raw.presses, text) }),
  };
}

/** What the phone test found, as things to fix. */
export function phoneBugs(r: ProbeReport): Bug[] {
  const bug = (text: string, serious = false): Bug => ({ text, from: 'phone', serious });
  return [
    ...(r.blank ? [bug('The screen stays blank when it opens on a phone.', true)] : []),
    ...r.errors.map((e) => bug(`Something goes wrong while it opens: ${e}`, true)),
    ...r.pressErrors.map((p) => bug(`Pressing "${p.what}" goes wrong: ${p.error}`, true)),
    ...r.tooWide.map((w) => bug(`Wider than the phone screen: "${w.what}" reaches ${w.width} px on a screen of ${PROBE_SIZE.width}.`)),
    ...r.smallTargets.map((t) => bug(`Too small to tap easily: "${t.what}" is ${t.width} by ${t.height} px, and needs 44 by 44.`)),
    ...r.smallText.map((t) => bug(`Too small to read: "${t.what}" is ${t.px} px, and needs at least 12.`)),
  ];
}
