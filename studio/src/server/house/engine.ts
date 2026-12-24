import { cancelRun, startRun, type RunHandle } from '../hub.js';
import { steady } from '../factory/engine.js';
import { aiName, companyOf, completeJson, isLimit, LlmError, newPurse, otherCompany, plainError, resolveModel, troubleOf, withPurse, type Effort, type Part } from '../llm/index.js';
import { assertBudget } from '../llm/budget.js';
import { getProvider } from '../llm/providers.js';
import { usableProviders } from '../llm/switch.js';
import { getSettings } from '../settings.js';
import { HttpError } from '../util.js';
import { sameTown, townFromAddress } from './address.js';
import { ARGUE_SYSTEM, argueRequest, checkArgument, pointsFor, type Argued } from './argue.js';
import { answerOf, FIELDS, readNumbers, relabel, startingNumbers, type FieldRule } from './maths.js';
import { applyEssentials, checkFacts, essentialsOf, onlyALink, READ_SYSTEM, readEssentials, readLink, readRequest, whatIsMissing } from './read.js';
import { findMismatches, findPlace, lookUp } from './records.js';
import { checkRules, noRules, RULES_SYSTEM, rulesRequest, townPages } from './rules.js';
import { houseToXlsx } from './sheet.js';
import { createJob, deleteJob, forgetJobs, getJob, listJobs, readPictures, rememberYou, savePictures, saveJob, type Job } from './store.js';
import { LIMIT_USD, LISTING_CHARS, MAX_INTERRUPTIONS, PICTURES, STEPS, YOUR_FIELDS, type HouseEvent, type HouseJob, type HouseSummary, type LabelKey, type Picture, type Question, type Step, type YourNumbers } from './types.js';

/**
 * "Buy a house or walk away": read the listing → official records → the town's rent rules → the
 * sums → argue against it → ready.
 *
 * It runs detached from any page and is saved after every step. The AIs only copy facts out and
 * argue; every number, the highest offer and the verdict are worked out by code in ./maths.ts.
 */

interface Work {
  job: Job;
  run: RunHandle;
  signal: AbortSignal;
}

/** Stops the work until they answer. */
class Ask extends Error {
  constructor(public question: Question) {
    super(question.text);
  }
}

const working = new Map<string, { run: RunHandle; finished: Promise<void> }>();

function tell(w: Work, message?: string) {
  if (message) w.job.message = message;
  saveJob(w.job);
  w.run.emit({ type: 'job', step: w.job.step, message: w.job.message } satisfies HouseEvent);
}

function launch(job: Job, message?: string) {
  const run = startRun('house', { refId: job.id, title: 'Buy a house or walk away' });
  const w: Work = { job, run, signal: run.signal };
  Object.assign(job, { status: 'working', question: null, runId: run.id, pausedBy: null });
  tell(w, message);
  const finished = work(w)
    .then(
      () => run.finish({ status: job.status }),
      (e) => stopWith(w, e),
    )
    .catch((e) => {
      console.error('[house] could not wind down', job.id, (e as Error)?.name);
      run.fail(new Error('Something went wrong.'));
    })
    .finally(() => working.delete(job.id));
  working.set(job.id, { run, finished });
}

async function work(w: Work) {
  const { job } = w;
  const purse = newPurse(job.limitUsd, job.spentUsd, (spent) => {
    w.run.addCost(spent - job.spentUsd);
    job.spentUsd = spent;
    saveJob(job);
    w.run.emit({ type: 'spend', spentUsd: spent } satisfies HouseEvent);
  });
  await withPurse(purse, async () => {
    for (const step of STEPS) {
      if (job.done.includes(step)) continue;
      w.signal.throwIfAborted();
      job.step = step;
      await RUN[step](w);
      w.signal.throwIfAborted();
      job.done.push(step);
      job.interruptions = 0;
      if (step === 'ready') Object.assign(job, { status: 'ready', step: null });
      tell(w);
    }
  });
}

const RUN: Record<Step, (w: Work) => Promise<void> | void> = { read, records, rules, sums, argue, ready };

const STOPPED = 'Stopped. Everything finished so far is kept.';

/** Puts the job to rest after anything that cut the work short. */
function stopWith(w: Work, e: unknown) {
  const { job, run } = w;
  if (w.signal.aborted) Object.assign(job, { status: 'stopped', message: STOPPED });
  else if (e instanceof Ask) Object.assign(job, { status: 'waiting', question: e.question, message: e.question.text, interruptions: 0 });
  else if (isLimit(e)) {
    const month = troubleOf(e) === 'month_limit';
    job.pausedBy = month ? 'month' : 'job';
    job.status = 'paused';
    job.message = month
      ? `${plainError(e)} Everything finished so far is kept.`
      : `Paused before going over its $${job.limitUsd} limit. About $${job.spentUsd.toFixed(2)} is spent (estimate), and the next step could cost more than what is left. Everything finished so far is kept.`;
  } else {
    // The companies' own error text can hold part of a key, so only our own mistakes are logged in full.
    if (!(e instanceof LlmError) && !(e instanceof HttpError)) console.error('[house]', job.id, e);
    Object.assign(job, { status: 'failed', message: plainError(e) });
  }
  tell(w);
  if (job.status === 'failed') run.fail(new Error(job.message));
  else run.finish({ status: job.status });
}

// ——— asking an AI ———

interface AskFor {
  system: string;
  parts: Part[];
  maxTokens: number;
  effort: Effort;
  /** Nobody from another company may step in for this one. */
  exact?: 'company';
}

/** One question to one AI, and which AI really answered. */
async function askOne(w: Work, model: string, garbled: string, q: AskFor): Promise<{ data: any; ref: string }> {
  let ref = model;
  const { data } = await steady(w.signal, garbled, () =>
    completeJson({ model, system: q.system, messages: [{ role: 'user', parts: q.parts }], maxTokens: q.maxTokens, effort: q.effort, exact: q.exact, signal: w.signal, source: 'house' }, (ev) => {
      if (ev.type === 'done' && ev.ref) ref = ev.ref;
    }),
  );
  return { data, ref };
}

/** Tries each AI in turn. A spending limit or Stop ends it at once. */
async function askAny(w: Work, models: string[], garbled: string, q: AskFor) {
  for (let i = 0; ; i++) {
    try {
      return await askOne(w, models[i], garbled, q);
    } catch (e) {
      if (w.signal.aborted || isLimit(e) || i + 1 >= models.length) throw e;
      tell(w, `${aiName(models[i])} couldn’t do this, so ${aiName(models[i + 1])} is doing it instead.`);
    }
  }
}

/** Their own choice first, then one from another company if they allow that. */
function readers(): string[] {
  const first = resolveModel('research');
  return [first, getSettings().autoSwitch ? otherCompany(first) : null].filter((m) => m !== null);
}

/** One AI from each working company that can look at pictures, with the one that normally reads first. */
function pictureReaders(): string[] {
  const first = resolveModel('research');
  const seeing = usableProviders().flatMap((pid) => {
    const p = getProvider(pid)!;
    const able = p.models.filter((m) => p.kind === 'mock' || m.tags?.includes('vision')).map((m) => `${pid}:${m.id}`);
    return able.length ? [able.includes(first) ? first : able[0]] : [];
  });
  return seeing.sort((a, b) => Number(companyOf(b) === companyOf(first)) - Number(companyOf(a) === companyOf(first))).slice(0, getSettings().autoSwitch ? 2 : 1);
}

// ——— 1: read the listing ———

const UNREADABLE = 'That page couldn’t be read. Listing sites often block this. Open it on your phone, then copy the text or take screenshots, and add them here.';

async function read(w: Work) {
  const { job, signal } = w;
  if (!job.facts) {
    const pictures = readPictures(job.id);
    const link = onlyALink(job.listing);
    if (link && job.hidden.page === undefined) {
      tell(w, 'Opening the listing.');
      job.hidden.page = await readLink(link, signal);
      saveJob(job);
    }
    const text = link ? job.hidden.page! : job.listing;
    if (!text && !pictures.length) throw new Ask({ kind: 'unreadable', text: UNREADABLE });

    const models = pictures.length ? pictureReaders() : readers();
    if (!models.length) throw new Ask({ kind: 'unreadable', text: 'None of your AIs that can look at pictures is working. Paste the listing’s text instead.' });
    tell(w, pictures.length ? 'Reading the listing and your pictures.' : 'Reading the listing.');
    const { data, ref } = await askAny(w, models, 'The AI’s answer about the listing couldn’t be read. Please try again.', {
      system: READ_SYSTEM,
      parts: readRequest(text, pictures),
      maxTokens: 12_000,
      effort: 'low',
      // Another company's AI may not be able to look at pictures.
      exact: pictures.length ? 'company' : undefined,
    });
    const { facts, unclear } = checkFacts(data, text, pictures.length > 0);
    // A page with neither an address nor a price wasn't the listing.
    if (link && !pictures.length && !facts.address && !facts.price) throw new Ask({ kind: 'unreadable', text: UNREADABLE });
    job.facts = facts;
    Object.assign(job.hidden, { unclear, reader: ref });
    saveJob(job);
  }
  const missing = whatIsMissing(job.facts, job.hidden.unclear);
  if (missing) throw new Ask({ kind: 'essentials', text: missing, found: essentialsOf(job.facts) });
  // They have been read, and only take up room from here on.
  savePictures(job.id, []);
}

// ——— 2: official records ———

async function records(w: Work) {
  const { job, signal } = w;
  const facts = job.facts!;
  const address = facts.address!.value;
  if (!job.hidden.looked) {
    tell(w, 'Finding the address.');
    const { place, towns, elsewhere } = await findPlace(address, signal);
    if (place.state === 'nothing' && !job.hidden.addressIsRight) {
      job.hidden.addressIsRight = true;
      const street = address.split(',')[0];
      const text = towns.length
        ? `There is a ${street} in more than one town: ${towns.slice(0, 5).join('; ')}. Add the town or ZIP code.`
        : elsewhere.length
          ? `The government’s address finder has this street and number in ${elsewhere.slice(0, 3).join('; ')}, not in the town given: ${address}. Check the town and ZIP code. If they are right, send it again as it is.`
          : `The government’s address finder doesn’t know ${address}. Check it for mistakes. If it is right, send it again as it is.`;
      throw new Ask({ kind: 'essentials', text, found: essentialsOf(facts) });
    }
    tell(w, 'Checking the tax record, nearby sales, rents, the flood map and today’s mortgage rate.');
    const { records, parcels, kind } = await lookUp(address, place, signal);
    job.records = records;
    Object.assign(job.hidden, { looked: true, parcels, kind: kind ?? undefined });
    saveJob(job);
  }
  const { parcels } = job.hidden;
  const { place } = job.records!;
  if (parcels?.length)
    throw new Ask({
      kind: 'which_property',
      text: parcels.length > 1 ? `More than one property in the tax records fits ${address}. Which one is it?` : place.state === 'found' && !sameTown(parcels[0].record.town, place.value.town) ? `The tax records only have ${parcels[0].record.address} in ${parcels[0].record.town}, not in ${place.value.town}. Is it this one?` : `The closest property in the tax records isn’t written the same way as ${address}. Is it this one?`,
      choices: parcels.map(({ id, label }) => ({ id, label })),
    });
  const { tax, sales } = job.records!;
  // What this house itself last sold for isn't something to compare it with.
  if (tax.state === 'found' && sales.state === 'found') sales.value = sales.value.filter((s) => s.address !== tax.value.address);
  job.mismatches = findMismatches(facts, job.records!, job.hidden.kind ?? null);
}

// ——— 3: the town's rent rules ———

async function rules(w: Work) {
  const { job, signal } = w;
  const { tax, place } = job.records!;
  const at = place.state === 'found' ? place.value : null;
  const town = (tax.state === 'found' && tax.value.town) || at?.town || townFromAddress(job.facts!.address!.value);
  if (!town) {
    job.rules = noRules('the town', 'The town isn’t known, so its rent rules couldn’t be looked up.');
    return;
  }
  tell(w, `Reading ${town}’s rent rules.`);
  const state = at?.state || job.facts!.address!.value.match(/[\s,]([A-Z]{2})\s*(\d{5}(-\d{4})?)?\s*$/)?.[1] || 'NJ';
  const { pages, couldnt } = await townPages(town, state, signal);
  if (!pages.length) {
    job.rules = noRules(town, couldnt);
    return;
  }
  try {
    const { data } = await askAny(w, readers(), 'The answer couldn’t be read.', { system: RULES_SYSTEM, parts: [{ type: 'text', text: rulesRequest(town, pages) }], maxTokens: 8000, effort: 'low' });
    job.rules = checkRules(data, town, pages);
  } catch (e) {
    // The sums don't depend on this, so the rest carries on without it.
    if (signal.aborted || isLimit(e)) throw e;
    job.rules = noRules(town, 'The town’s pages were found, but no AI could read them.');
  }
}

// ——— 4: the sums ———

function sums(w: Work) {
  const { job } = w;
  tell(w, 'Working out the money.');
  const start = startingNumbers(job.facts!, job.records, job.you);
  if (!start) throw new Error('the essentials were checked, so the sums should start');
  Object.assign(job, { ...start, numbersAt: Date.now() });
}

// ——— 5: argue against it ———

async function argue(w: Work) {
  const { job } = w;
  const reader = job.hidden.reader ?? resolveModel('research');
  const mine = companyOf(reader);
  const verifier = resolveModel('verifier');
  const first = companyOf(verifier) === mine ? otherCompany(reader, { want: 'strong' }) : verifier;
  // The reader only argues against its own reading when nobody else can, and the page says so.
  const models = [first, first && otherCompany(reader, { want: 'strong', avoid: [companyOf(first)] }), reader].filter((m) => m !== null);
  const { records } = job;
  const year = (records?.tax.state === 'found' && records.tax.value.yearBuilt) || job.facts?.yearBuilt?.value || null;
  for (const model of models) {
    tell(w, `${aiName(model)} is looking for reasons not to buy.`);
    const at = Date.now();
    const points = pointsFor(job);
    let best: Argued | null = null;
    try {
      let problem: string | null = null;
      // A second try when some reasons had to be thrown away.
      for (let i = 0; i < 2 && (best?.reasons.length ?? 0) < 3; i++) {
        const { data } = await askOne(w, model, 'The answer couldn’t be read.', { system: ARGUE_SYSTEM, parts: [{ type: 'text', text: argueRequest(points, problem) }], maxTokens: 10_000, effort: 'medium', exact: 'company' });
        const got = checkArgument(data, points, year);
        if (got.reasons.length >= (best?.reasons.length ?? 1)) best = got;
        problem = 'Your last answer had reasons with numbers that aren’t in the facts, or that named no fact. Give three that only use what is there.';
      }
    } catch (e) {
      if (w.signal.aborted || (isLimit(e) && !best)) throw e;
    }
    if (best) {
      job.against = { by: aiName(model), independent: companyOf(model) !== mine, ...best, at };
      return;
    }
  }
}

// ——— 6: ready ———

function ready({ job }: Work) {
  const missed = Object.values(job.records!).filter((r) => r.state === 'couldnt').length + (job.rules?.couldnt ? 1 : 0);
  job.message = ['Finished.', missed ? `${missed} ${missed === 1 ? 'thing' : 'things'} couldn’t be looked up.` : '', job.against ? '' : 'No AI could argue against it, so there are no reasons not to buy here.'].filter(Boolean).join(' ');
}

// ——— what the endpoints call ———

const view = ({ hidden: _, ...job }: Job): HouseJob => job;

function assertOn() {
  if (!getSettings().workflows.enabled) throw new HttpError(403, 'Workflows are switched off in Settings.');
}

/** Says so straight away, instead of starting work that pauses at once. */
function assertMonth() {
  try {
    assertBudget();
  } catch (e) {
    throw new HttpError(402, plainError(e));
  }
}

function readLimit(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < LIMIT_USD.min || v > LIMIT_USD.max) throw new HttpError(400, `Choose a spending limit from $${LIMIT_USD.min} to $${LIMIT_USD.max}.`);
  return Math.round(v * 100) / 100;
}

function readYou(raw: any): YourNumbers {
  const read = (v: unknown, f: FieldRule) => {
    if (typeof v !== 'number' || !(v >= f.min && v <= f.max)) throw new HttpError(400, `${f.label} has to be a number from ${f.min.toLocaleString('en-US')} to ${f.max.toLocaleString('en-US')}.`);
    return v;
  };
  const examples = YOUR_FIELDS.filter((k) => Array.isArray(raw?.examples) && raw.examples.includes(k));
  return { ...(examples.length ? { examples } : {}), living: raw?.living === true, cash: read(raw?.cash, FIELDS.cash), downPct: read(raw?.downPct, FIELDS.downPct), wantMonthly: read(raw?.wantMonthly, FIELDS.wantMonthly) };
}

/** The listing's text or link, the screenshots, or both. */
function readListing(body: any): { listing: string; pictures: Picture[] } {
  const listing = typeof body?.listing === 'string' ? body.listing.trim() : '';
  if (listing.length > LISTING_CHARS) throw new HttpError(400, `That is too long. Keep it under ${LISTING_CHARS.toLocaleString('en-US')} letters, or paste just the part about this house.`);
  const raw = Array.isArray(body?.pictures) ? body.pictures : [];
  if (raw.length > PICTURES.max) throw new HttpError(400, `Add up to ${PICTURES.max} pictures.`);
  const pictures = raw.map((p: any): Picture => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(p?.mediaType) || typeof p.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(p.data)) throw new HttpError(400, 'One of those pictures couldn’t be read. Try a screenshot instead.');
    if (p.data.length > PICTURES.chars) throw new HttpError(400, 'One of those pictures is too big. Try a screenshot instead.');
    return { mediaType: p.mediaType, data: p.data };
  });
  if (!pictures.length && listing.length < 10) throw new HttpError(400, 'Paste the listing or its link, or add screenshots.');
  return { listing, pictures };
}

export function summaries(): HouseSummary[] {
  return listJobs().map((j) => {
    const a = answerOf(j);
    return {
      id: j.id, status: j.status, message: j.message, spentUsd: j.spentUsd, limitUsd: j.limitUsd, createdAt: j.createdAt, updatedAt: j.updatedAt,
      name: j.facts?.address?.value ?? null,
      answer: a && { kind: a.verdict.kind, title: a.verdict.title, asking: j.numbers!.asking, highestOffer: a.results.highestOffer, monthly: a.results.rented.expected.left, monthlyLiving: a.results.living?.expected.left ?? null },
    };
  });
}

export const readJob = (id: string) => view(getJob(id));

export function startJob(body: any): string {
  assertOn();
  const { listing, pictures } = readListing(body);
  const you = readYou(body?.you);
  const limit = body?.limitUsd == null ? LIMIT_USD.default : readLimit(body.limitUsd);
  assertMonth();
  rememberYou(you);
  const job = createJob(listing, pictures, you, limit);
  launch(job);
  return job.id;
}

/** Stops the work and waits for it to wind down, but never keeps them waiting long. */
export async function stopJob(id: string): Promise<HouseJob> {
  const job = getJob(id);
  const live = working.get(id);
  if (live) {
    live.run.emit({ type: 'job', step: job.step, message: 'Stopping.' } satisfies HouseEvent);
    cancelRun(live.run.id);
    await Promise.race([live.finished, new Promise((r) => setTimeout(r, 8000).unref())]);
  } else if (['working', 'waiting', 'paused'].includes(job.status)) {
    Object.assign(job, { status: 'stopped', question: null, message: STOPPED });
    saveJob(job);
  }
  return view(job);
}

export function continueJob(id: string, body: any): HouseJob {
  assertOn();
  const job = getJob(id);
  const limit = body?.limitUsd == null ? null : readLimit(body.limitUsd);
  if (job.status === 'ready') throw new HttpError(409, 'This one is already finished.');
  if (job.status === 'working') throw new HttpError(409, 'It is already working.');
  // Stop was pressed a moment ago and the last call hasn't let go yet.
  if (working.has(id)) throw new HttpError(409, 'It is still stopping. Try again in a moment.');
  assertMonth();
  if (job.pausedBy === 'job' && (limit ?? 0) <= job.limitUsd) throw new HttpError(400, job.limitUsd >= LIMIT_USD.max ? `This has reached $${LIMIT_USD.max}, the most one house can spend.` : 'Choose a higher limit to carry on.');
  if (job.question) answer(job, job.question, body);
  if (limit !== null) job.limitUsd = Math.max(limit, job.limitUsd);
  job.interruptions = 0;
  launch(job, 'Carrying on.');
  return view(job);
}

/** Puts in what they answered. Throws, changing nothing, when the answer can't be used. */
function answer(job: Job, q: Question, body: any) {
  if (q.kind === 'essentials') {
    const e = readEssentials(body?.essentials);
    if ('problem' in e) throw new HttpError(400, e.problem);
    // A corrected address is a new one to look up, and may be asked about again.
    if (e.address !== job.facts?.address?.value) job.hidden.addressIsRight = false;
    job.facts = applyEssentials(job.facts, e);
    job.hidden.unclear = [];
  } else if (q.kind === 'unreadable') {
    const { listing, pictures } = readListing(body);
    Object.assign(job, { listing, pictures: pictures.length });
    delete job.hidden.page;
    savePictures(job.id, pictures);
  } else {
    if (body?.parcelId === undefined) throw new HttpError(400, 'Choose the right property, or “None of these”.');
    const p = job.hidden.parcels?.find((x) => x.id === body.parcelId);
    if (body.parcelId !== null && !p) throw new HttpError(400, 'That property isn’t one of the choices.');
    if (p) {
      job.records!.tax = { state: 'found', value: p.record, at: job.records!.tax.at };
      job.hidden.kind = p.kind;
    } else job.records!.tax = { state: 'nothing', why: 'You said none of the ones found was this house.', at: job.records!.tax.at };
    job.hidden.parcels = [];
  }
}

/** Numbers sent by the page, checked, with "you typed" put on what changed. */
function readChange(job: Job, body: any) {
  const { numbers } = job;
  if (!numbers) throw new HttpError(409, 'The sums aren’t done yet.');
  const r = readNumbers(body?.numbers);
  if ('problem' in r) throw new HttpError(400, r.problem);
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? [...new Set(v)] : []);
  const confirmed = list(body.confirmed).filter((k): k is LabelKey => typeof k === 'string' && Object.hasOwn(job.labels, k));
  const left = list(body.left).filter((i): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < numbers.homes.length);
  return { numbers: r.numbers, labels: relabel({ ...job, numbers }, r.numbers, confirmed, left) };
}

/** No AI and no cost. */
export function saveNumbers(id: string, body: any): HouseJob {
  const job = getJob(id);
  const change = readChange(job, body);
  // Saving the same numbers again doesn't make the reasons not to buy out of date.
  if (Object.keys(change.numbers).some((k) => JSON.stringify((change.numbers as any)[k]) !== JSON.stringify((job.numbers as any)[k]))) job.numbersAt = Date.now();
  Object.assign(job, change);
  if (typeof body.homesConfirmed === 'boolean') job.homesConfirmed = body.homesConfirmed;
  saveJob(job);
  return view(job);
}

export async function makeSheet(id: string, body: any): Promise<{ name: string; file: Buffer }> {
  const job = getJob(id);
  if (!job.numbers) throw new HttpError(409, 'The sums aren’t done yet.');
  const file = await houseToXlsx(body?.numbers == null ? job : { ...job, ...readChange(job, body) });
  return { name: `${(job.facts?.address?.value ?? 'House').replace(/[^\w\s-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80)}.xlsx`, file };
}

export async function removeJob(id: string) {
  await stopJob(id);
  deleteJob(id);
}

/** Called once when the server starts: carry on with houses a restart cut off, from their last finished step. */
export function resumeHouseJobs() {
  forgetJobs();
  for (const { id } of listJobs().filter((j) => j.status === 'working').reverse()) {
    const job = getJob(id);
    job.interruptions++;
    if (getSettings().workflows.enabled && job.interruptions < MAX_INTERRUPTIONS) launch(job, 'Carrying on after a restart.');
    else {
      const why = job.interruptions >= MAX_INTERRUPTIONS ? `This was cut off ${job.interruptions} times at the same step, so it has stopped.` : 'Workflows are switched off in Settings, so this has stopped.';
      Object.assign(job, { status: 'stopped', message: `${why} Everything finished so far is kept.` });
      saveJob(job);
    }
  }
}
