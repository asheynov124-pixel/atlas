/**
 * Run with: node --test src/hop/policy.test.mjs  (Node 22.18 or newer)
 *
 * The hop files import a few modules that live in the host app. Those are replaced
 * by the small stand-ins below. The policy, clock, manifest and corpus are the real files.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const manifestUrl = new URL('../manifest/continuity.manifest.ts', import.meta.url).href;
const standIns = {
  zustand: `export const create = () => (init) => {
    let state;
    const get = () => state;
    const set = (next) => { state = { ...state, ...next }; };
    state = init(set, get);
    return { getState: get };
  };`,
  'zustand/middleware': 'export const persist = (init) => init;',
  './storage': 'export const jsonStorage = () => undefined; export const storeKey = (name) => name;',
  '../manifest': `export { continuityManifest as manifest } from ${JSON.stringify(manifestUrl)};`,
  '../markup': 'export const p = (text) => ({ text }); export const countWords = () => 0;',
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(standIns, specifier)) {
      return { url: `data:text/javascript,${encodeURIComponent(standIns[specifier])}`, shortCircuit: true };
    }
    if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
      const url = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(url))) return nextResolve(url.href, context);
    }
    return nextResolve(specifier, context);
  },
});

const { canOpenDirectly, hopCopy, hopStatus } = await import('./gate.ts');
const { useHops } = await import('../state/hops.ts');
const { continuityManifest } = await import(manifestUrl);
const { continuityById, continuityCorpus } = await import('../data/mock/continuity.ts');

const { min, max } = continuityManifest.hopClock;
const clocks = Array.from({ length: max - min + 1 }, (_, i) => min + i);

/** Ids of every record that this record's text or quick facts link to. */
function linkedIds(record) {
  const paragraphs = [...record.lead, ...record.sections.flatMap((s) => s.paragraphs)];
  const inText = paragraphs.flatMap(({ text }) => [...text.matchAll(/\[\[([^\]|]+)/g)].map((m) => m[1]));
  const inFacts = (record.quickFacts ?? []).flatMap((f) => (f.linkTo ? [f.linkTo] : []));
  return [...inText, ...inFacts];
}

test('the Book 8 demo in HOP.md holds at the default clock', () => {
  assert.equal(useHops.getState().clock, 8);
  const statuses = Object.fromEntries(continuityCorpus.map((r) => [r.id, hopStatus(r)]));
  assert.deepEqual(statuses, {
    'book-8': 'safe',
    odysseus: 'safe',
    troy: 'safe',
    'ithaca-world': 'safe',
    alcinous: 'sealed',
    scheria: 'sealed',
    penelope: 'sealed',
    ithaca: 'sealed',
    'the-return': 'unborn',
  });
});

test('every link in the corpus points at a record', () => {
  for (const record of continuityCorpus) {
    for (const id of linkedIds(record)) assert.ok(continuityById[id], `${record.id} links to ${id}`);
  }
});

test('a safe page never links to an unborn record, at any clock', () => {
  const named = [];
  for (const clock of clocks) {
    for (const record of continuityCorpus.filter((r) => hopStatus(r, clock) === 'safe')) {
      for (const id of linkedIds(record)) {
        if (hopStatus(continuityById[id], clock) === 'unborn') named.push(`book ${clock}: ${record.id} -> ${id}`);
      }
    }
  }
  assert.deepEqual(named, []);
});

test('Odysseus is sealed until book 8, because his page tells book 8', () => {
  const { odysseus } = continuityById;
  for (const clock of clocks) {
    assert.equal(hopStatus(odysseus, clock), clock < 8 ? 'sealed' : 'safe', `book ${clock}`);
  }
});

test('stepping past Penelope opens her page and leaves the return unborn', () => {
  const { penelope, 'the-return': theReturn } = continuityById;
  const before = useHops.getState().clock;
  try {
    useHops.getState().advanceTo(penelope.spoil);
    assert.equal(useHops.getState().clock, 19);
    assert.equal(canOpenDirectly(penelope), true);
    assert.equal(hopStatus(theReturn), 'unborn');
    assert.ok(!linkedIds(penelope).includes('the-return'));
  } finally {
    useHops.getState().setClock(before);
  }
});

test('the unborn sheet does not name the record', () => {
  const theReturn = continuityById['the-return'];
  assert.deepEqual(hopCopy('unborn', theReturn, 8), {
    title: 'This has not happened yet',
    body: 'This first appears after book 8.',
    stay: 'Stay',
  });
});

test('the unborn sheet stays nameless for any manifest wording', (t) => {
  const copy = continuityManifest.hopCopy;
  const { unbornBody } = copy;
  t.after(() => { copy.unbornBody = unbornBody; });
  const rec = { title: 'The return', spoil: 22 };

  copy.unbornBody = '{title} waits for {unit} {spoil}, not {clock}.';
  assert.equal(hopCopy('unborn', rec, 8).body, 'This waits for book 22, not 8.');

  copy.unbornBody = undefined;
  assert.equal(hopCopy('unborn', rec, 8).body, 'This first appears after book 8.');
});

test('the sealed and extra sheets still name the record', () => {
  const { penelope } = continuityById;
  assert.equal(hopCopy('sealed', penelope, 8).body, 'Penelope continues after book 8.');
  assert.equal(hopCopy('extra', penelope, 8).body, 'Penelope is not on this side of the watermark.');
});
