import type { ElementHandle, Page } from 'playwright-core';
import { LIMITS, SCREENS, type TestProblem, type TestReport, type TestStep } from './types.js';
import { addressOf, openBrowser, serveApp, type Served } from './browser.js';

/**
 * Uses an app the way a person would: opens it on a phone-size screen, fills in the boxes, taps
 * everything that can be tapped, and writes down what went wrong. No AI is involved, so it is free
 * and does the same thing every time.
 */

/** A press that leads somewhere is followed before its neighbours, ways out come after that, and anything that deletes comes last. */
const LEAVES = /^(close|cancel|back|dismiss|done|not now|no|×|✕|x)\b|^[×✕←]/i;
const DESTROYS = /\b(delete|remove|clear|reset|erase|log ?out|sign ?out|empty|trash|discard)\b/i;
/** Many rows of a list share one kind of button. A calculator shares one kind of key, so a dozen are tried. */
const ALIKE = 12;

// ——— inside the page ———

/** Runs before the app. Counts anything that shows a press did something. */
const WATCH = `(() => {
  // The functions below are written in TypeScript, and the tool that runs it wraps them in this.
  window.__name = (f) => f;
  const w = { changes: 0 };
  Object.defineProperty(window, '__tester', { value: w });
  new MutationObserver((l) => { w.changes += l.length; }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
  for (const e of ['scroll', 'play', 'pause', 'fullscreenchange', 'hashchange', 'popstate']) addEventListener(e, () => { w.changes++; }, true);
  const count = (o, k) => { try { const f = o && o[k]; if (typeof f === 'function') Object.defineProperty(o, k, { configurable: true, value: function () { w.changes++; return f.apply(this, arguments); } }); } catch {} };
  count(navigator.clipboard, 'writeText'); count(navigator, 'share'); count(window, 'print'); count(window.speechSynthesis, 'speak'); count(HTMLInputElement.prototype, 'showPicker'); count(window, 'open');
  addEventListener('click', (e) => { const f = e.target && e.target.closest && e.target.closest('label, input[type=file], a[download]'); if (f && (f.matches('input,a') || f.querySelector('input[type=file]'))) w.changes++; }, true);
})()`;

export interface Seen {
  i: number;
  key: string;
  /** The same for buttons that sit in the same place in a repeated part, such as one per row. */
  place: string;
  label: string;
  kind: string;
  /** It is already the chosen one, so pressing it again rightly does nothing. */
  chosen: boolean;
  covered: boolean;
}

/** Lists what can be pressed now, and keeps the elements themselves in the page for later. */
function look(): Seen[] {
  const w = (window as any).__tester;
  const cut = (s: string | null | undefined, n: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const all = [...document.querySelectorAll<HTMLElement>('button,summary,a[href],input[type=checkbox],input[type=radio],input[type=button],input[type=submit],[role=button],[role=tab],[role=switch],[role=checkbox],[role=menuitem],[role=option],[onclick]')];
  w.found = all;
  const used = new Map<string, number>();
  return all.flatMap((el, i) => {
    const input = el as HTMLInputElement;
    const label = input.labels?.[0] ?? null;
    // A styled tick box is often hidden behind its label, which is what a person taps.
    const target = /^(checkbox|radio)$/.test(input.type ?? '') && label ? label : el;
    const r = target.getBoundingClientRect();
    if ((el as any).disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[inert]') || r.width < 3 || r.height < 3 || !target.checkVisibility({ visibilityProperty: true } as any) || getComputedStyle(target).pointerEvents === 'none') return [];
    w.found[i] = target;
    const role = el.getAttribute('role');
    const kind = role === 'tab' ? 'tab' : el.tagName === 'A' ? 'link' : /^(checkbox|radio)$/.test(input.type ?? '') || role === 'switch' || role === 'checkbox' ? 'choice' : 'button';
    const text = cut(el.getAttribute('aria-label') || el.innerText || (kind === 'choice' ? label?.innerText : '') || el.title || input.value || el.querySelector('img')?.alt || el.querySelector('title')?.textContent, 60);
    let place = '';
    for (let p: HTMLElement | null = el, d = 0; p && p !== document.body && d < 7; p = p.parentElement, d++) place += `${p.tagName}${p.getAttribute('role') ?? ''}/`;
    const same = `${place}|${text}`;
    const nth = used.get(same) ?? 0;
    used.set(same, nth + 1);
    const top = (() => {
      const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), y = r.top + r.height / 2;
      if (y < 0 || y >= innerHeight) return null; // off screen: known only once it is scrolled to
      return document.elementFromPoint(x, y);
    })();
    const chosen = ['aria-selected', 'aria-pressed', 'aria-current', 'aria-checked'].some((a) => /^(true|page|step)$/.test(el.getAttribute(a) ?? '')) || (input.type === 'radio' && input.checked);
    return [{ i, key: `${same}|${nth}`, place, label: text, kind, chosen, covered: !!top && !target.contains(top) && !top.contains(target) }];
  });
}

/** Puts something sensible in every empty box on screen. Returns what it filled. */
function boxes(): { i: number; label: string; value: string }[] {
  const w = (window as any).__tester;
  const all = [...document.querySelectorAll<HTMLInputElement>('input,textarea,select')];
  w.boxes = all;
  const day = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  const plain: Record<string, string> = { email: 'test@example.com', tel: '2015550123', url: 'https://example.com', password: 'Test-pass-123', date: day, time: '09:30', month: day.slice(0, 7), 'datetime-local': `${day}T09:30`, search: 'test' };
  return all.flatMap((el, i) => {
    if (el.disabled || el.readOnly || el.value || !el.checkVisibility({ visibilityProperty: true } as any)) return [];
    const type = el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'text' : el.type;
    if (/^(checkbox|radio|file|range|color|hidden|button|submit|reset|image|week)$/.test(type)) return [];
    let value = plain[type] ?? 'Test entry';
    if (type === 'number') {
      const min = el.min === '' ? 1 : Number(el.min), max = el.max === '' ? Infinity : Number(el.max);
      value = String(Math.min(Math.max(5, min), max));
    }
    if (type === 'select') value = [...(el as unknown as HTMLSelectElement).options].find((o) => o.value && !o.disabled)?.value ?? '';
    if (!value) return [];
    if (el.maxLength > 0) value = value.slice(0, el.maxLength);
    const label = (el.labels?.[0]?.innerText || el.getAttribute('aria-label') || el.placeholder || el.name || 'a box').replace(/\s+/g, ' ').trim().slice(0, 60);
    return [{ i, label, value }];
  });
}

function state() {
  const b = document.body;
  const shows = !!b && (!!b.innerText.trim() || [...b.querySelectorAll('img,svg,canvas,video,input,button,textarea,select')].some((e) => (e as HTMLElement).checkVisibility() && e.getBoundingClientRect().width > 2));
  const page = document.scrollingElement ?? document.documentElement;
  const clipped = [document.documentElement, b].some((e) => e && /hidden|clip/.test(getComputedStyle(e).overflowX));
  return { blank: !shows, changes: (window as any).__tester.changes as number, tooWide: clipped ? 0 : Math.max(0, page.scrollWidth - innerWidth), canvas: !!document.querySelector('canvas'), at: location.href };
}

// ——— the tester ———

const quoted = (s: Seen) => (s.label ? `“${s.label}”` : s.kind === 'link' ? 'a link with no name' : 'a button with no name');
const clean = (m: string) => m.replace(/^Uncaught (\(in promise\) )?/, '').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, 240);
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Frozen extends Error {}
/** An app stuck in a loop never answers, so nothing waits on it for long. */
const within = <T>(p: Promise<T>, ms = 8000): Promise<T> => {
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<never>((_, no) => (t = setTimeout(() => no(new Frozen()), ms)))]).finally(() => clearTimeout(t));
};

export interface Watcher {
  signal: AbortSignal;
  /** Called after each step with everything so far. */
  step(report: TestReport): void;
  shot(n: number, jpeg: Buffer): void;
}

/** Couldn't be tested, through no fault of the app. */
export class CouldntTest extends Error {}

export async function useApp(projectId: string, w: Watcher): Promise<TestReport> {
  const report: TestReport = { steps: [], problems: [], pressed: 0, filled: 0, left: [], summary: '' };
  const told = new Set<string>();
  const problem = (text: string, serious: boolean, step = report.steps.at(-1), same = text) => {
    if (told.has(same) || report.problems.length >= 40) return;
    told.add(same);
    report.problems.push({ text, serious, step: step?.n });
    if (step && !step.problem) step.problem = text;
  };

  const { context, close } = await openBrowser(SCREENS.phone, w.signal);
  // Whatever happens, no test goes on for longer than this. The next one is waiting.
  let late = false;
  const alarm = setTimeout(() => ((late = true), void close()), LIMITS.longest);
  const stop = () => void close();
  w.signal.addEventListener('abort', stop, { once: true });
  try {
    const served = await serveApp(context, projectId, w.signal);
    await context.addInitScript(WATCH);
    const page = context.pages()[0] ?? (await context.newPage());
    /** Whatever happens now happened because of this, e.g. `pressing “Save”`. */
    let during = 'opening';
    /** Where that button is. One that changes its own name ("Turn on" to "On") is still the same button. */
    let spot = '';
    let events = 0;
    context.on('page', (p) => p !== page && (events++, void p.close().catch(() => {})));
    page.on('dialog', (d) => (events++, void d.accept(d.type() === 'prompt' ? 'Test entry' : undefined).catch(() => {})));
    page.on('download', () => events++);
    const blame = (m: string) => (during === 'opening' ? `Something goes wrong while it opens: ${m}` : `${cap(during)} goes wrong: ${m}`);
    page.on('pageerror', (e) => {
      const m = clean(e.message || String(e));
      problem(blame(m), true, report.steps.at(-1), during === 'opening' ? m : `${spot}|${m}`);
    });
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const text = clean(m.text());
      // Missing files are listed by name below, and React repeats a crash that has already been reported.
      if (/^Failed to load resource|^The above error occurred|Content Security Policy|^%o/.test(text)) return;
      problem(`It reports an error ${during === 'opening' ? 'while it opens' : `after ${during}`}: ${text}`, false);
    });
    const crashed = new Promise<never>((_, no) => page.on('crash', () => no(new Frozen())));
    crashed.catch(() => {});
    const ask = <T>(p: Promise<T>, ms?: number) => within(Promise.race([p, crashed]), ms);

    const picture = async (step: TestStep) => {
      if (step.n > LIMITS.shots) return;
      // Leaves out an animation's movement, so a picture never waits for one to end.
      const jpeg = await within(page.screenshot({ type: 'jpeg', quality: 55, animations: 'disabled', timeout: 6000 })).catch(() => null);
      if (jpeg) (step.shot = true), w.shot(step.n, jpeg);
    };
    const step = (did: string): TestStep => {
      const s: TestStep = { n: report.steps.length + 1, did, shot: false };
      report.steps.push(s);
      return s;
    };
    /** Waits until the screen has been still for a moment. */
    const settle = async (most: number) => {
      const until = Date.now() + most;
      let last = -1;
      for (;;) {
        const s = await ask(page.evaluate(state));
        if ((s.changes === last && !s.blank) || Date.now() > until) return s;
        last = s.changes;
        await nap(250);
      }
    };
    const open = async () => {
      await ask(page.goto(addressOf(projectId), { waitUntil: 'load', timeout: 25_000 }), 27_000).catch((e) => {
        if (e instanceof Frozen) throw e;
        /* a slow picture or font: what is on screen is judged below */
      });
      return settle(8000);
    };
    const lostPages = (s?: TestStep) => {
      for (const p of served.lost.splice(0)) problem(during === 'opening' ? `It tries to go to a page that doesn’t exist (${p}).` : `${cap(during)} goes to a page that doesn’t exist (${p}).`, true, s);
    };

    try {
      const first = step('Opened the app on a phone-size screen');
      let now = await open();
      await picture(first);
      lostPages(first);
      if (now.blank) {
        if (served.unreachable.size) throw new CouldntTest(`Part of this app is loaded from the web (${[...served.unreachable].join(', ')}) and couldn’t be reached just now, so this says nothing about your app. Try again in a few minutes.`);
        problem('The screen stays blank when it opens.', true, first);
        return finish(report, served);
      }
      if (now.tooWide > 1) problem('The first screen is wider than a phone, so it slides sideways.', false, first);
      w.step(report);

      const deadline = Date.now() + LIMITS.ms;
      const pressed = new Set<string>();
      const places = new Map<string, number>();
      const filled = new Set<string>();
      const boxesFilled = new Set<string>();
      let before = new Set<string>();
      let restarts = 0;
      let left: Seen[] = [];
      while (report.pressed < LIMITS.presses && Date.now() < deadline && !w.signal.aborted) {
        const did: string[] = [];
        for (const b of await ask(page.evaluate(boxes))) {
          // A box the app empties again after each use is only filled twice.
          const key = `${b.label}|${filled.has(b.label) ? 2 : 1}`;
          if (filled.has(key)) continue;
          filled.add(b.label).add(key);
          const el = (await ask(page.evaluateHandle((i) => (window as any).__tester.boxes[i], b.i))).asElement() as ElementHandle<HTMLInputElement> | null;
          during = `filling in ${b.label}`;
          spot = b.label;
          const isList = !!el && (await ask(el.evaluate((e) => e.tagName === 'SELECT')));
          const ok = el && (await (isList ? el.selectOption(b.value, { timeout: 1500 }) : el.fill(b.value, { timeout: 1500 })).then(() => true, () => false));
          if (ok) did.push(b.label);
          // Notices an app that the typing has locked up.
          await ask(page.evaluate(state));
        }
        for (const d of did) boxesFilled.add(d);
        report.filled = boxesFilled.size;

        const seen = await ask(page.evaluate(look));
        const open_ = seen.filter((s) => !pressed.has(s.key) && (places.get(s.place) ?? 0) < ALIKE);
        const order = (s: Seen) => (DESTROYS.test(s.label) ? 4 : 0) + (LEAVES.test(s.label) ? 2 : 0) + (before.has(s.key) ? 1 : 0);
        const next = open_.filter((s) => !s.covered).sort((a, b) => order(a) - order(b))[0];
        left = open_;
        before = new Set(seen.map((s) => s.key));
        if (!next) {
          // Whatever is left is behind something, such as a window that won't close. Starting again clears it.
          if (!open_.length || restarts++ >= 2) break;
          during = 'opening';
          await open();
          continue;
        }
        pressed.add(next.key);
        places.set(next.place, (places.get(next.place) ?? 0) + 1);
        report.pressed++;
        during = `pressing ${quoted(next)}`;
        spot = next.place;
        const s = step(`${did.length ? `Filled in ${did.join(', ')}, then pressed` : 'Pressed'} ${quoted(next)}`);
        const was = await ask(page.evaluate(state));
        const had = { events, asked: served.asked };
        const el = (await ask(page.evaluateHandle((i) => (window as any).__tester.found[i], next.i))).asElement() as ElementHandle<HTMLElement> | null;
        // A real tap where the button is, so one that is covered by something doesn't count as pressed.
        const missed = await ask(el ? el.click({ timeout: 2500 }).then(() => '', (e) => String(e.message)) : Promise.resolve('gone'), 6000);
        now = await settle(1500);
        // Some things answer after a second or so.
        const quiet = () => now.changes === was.changes && now.at === was.at && events === had.events && served.asked === had.asked;
        if (quiet() && !missed) (await nap(900), (now = await settle(500)));
        await picture(s);
        lostPages(s);
        if (now.blank) {
          problem(`The screen goes blank after ${during}.`, true, s);
          during = 'opening';
          now = await open();
          if (now.blank) {
            problem('The app doesn’t come back after that, even when it is opened again.', true, s);
            break;
          }
        } else if (/intercepts pointer events/.test(missed)) problem(`${cap(quoted(next))} can’t be tapped, because something else is on top of it.`, true, s);
        else if (!missed && quiet() && !next.chosen && !now.canvas && !s.problem) problem(`${cap(during)} doesn’t seem to do anything.`, false, s);
        if (now.tooWide > 1 && !was.tooWide) problem(`After ${during}, the screen is wider than a phone.`, false, s);
        w.step(report);
      }
      report.left = [...new Set(left.filter((s) => !pressed.has(s.key) && s.label).map((s) => s.label))].slice(0, 20);

      if (!w.signal.aborted) {
        during = 'opening';
        const s = step('Opened it again on a computer-size screen');
        await ask(page.setViewportSize(SCREENS.computer));
        now = await open();
        await picture(s);
        if (now.blank) problem('The screen stays blank on a computer.', true, s);
        if (now.tooWide > 1) problem('It is too wide for a computer screen, so it slides sideways.', false, s);
        w.step(report);
      }
    } catch (e) {
      if (w.signal.aborted || e instanceof CouldntTest) throw e;
      if (!(e instanceof Frozen) && !late) throw e;
      problem(during === 'opening' ? 'The app freezes when it opens.' : `The app freezes after ${during}.`, true);
    }
    return finish(report, served);
  } finally {
    clearTimeout(alarm);
    w.signal.removeEventListener('abort', stop);
    await close();
  }

  function finish(r: TestReport, served: Served) {
    for (const f of [...served.missing].slice(0, 5)) problem(`It asks for a file that isn’t there: ${f}`, false, r.steps[0]);
    for (const h of [...served.unreachable].slice(0, 3)) problem(`It uses something from ${h}, which couldn’t be reached during this test.`, false, r.steps[0]);
    r.summary = summary(r);
    return r;
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

export function summary(r: Pick<TestReport, 'pressed' | 'filled' | 'problems' | 'left'>): string {
  const did = `Pressed ${many(r.pressed, 'button')}${r.filled ? ` and filled in ${many(r.filled, 'box', 'boxes')}` : ''}.`;
  const bad = r.problems.filter((p) => p.serious).length;
  const small = r.problems.length - bad;
  const found = !r.problems.length ? 'Nothing broke.' : [bad && `${many(bad, 'thing')} ${bad === 1 ? 'is' : 'are'} broken`, small && `${many(small, 'smaller thing')} to look at`].filter(Boolean).join(', and ') + '.';
  return `${did} ${cap(found)}${r.left.length ? ` It didn’t get to ${many(r.left.length, 'button')}.` : ''}`;
}
