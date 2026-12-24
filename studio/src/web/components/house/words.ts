import { niceDate, rentReceived, usd } from '../../../server/house/maths';
import { STEPS, type CaseName, type CaseNumbers, type HouseJob, type HouseSummary, type JobStatus, type LabelKey, type Labels, type LimitReason, type Month, type Numbers, type Step, type VerdictKind } from '../../../server/house/types';

type Tone = 'default' | 'good' | 'warn' | 'bad' | 'accent';

export const HOUSE_STATUS: Record<JobStatus, { label: string; tone: Tone }> = {
  working: { label: 'Working', tone: 'accent' },
  waiting: { label: 'Needs you', tone: 'warn' },
  paused: { label: 'Paused', tone: 'warn' },
  stopped: { label: 'Stopped', tone: 'default' },
  failed: { label: 'Didn’t finish', tone: 'bad' },
  ready: { label: 'Ready', tone: 'good' },
};
export const VERDICT_TONE: Record<VerdictKind, Tone> = { yes: 'good', only_if: 'warn', walk: 'bad', cant_say: 'default' };

/** The house they would most want to know about, or undefined when there is none under way or finished. */
export function houseToShow(houses: HouseSummary[]): HouseSummary | undefined {
  const order: JobStatus[] = ['waiting', 'paused', 'working', 'ready'];
  return houses.filter((h) => order.includes(h.status)).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.updatedAt - a.updatedAt)[0];
}

/** One line for the Home button: the verdict once there is one, or what it is doing. */
export const houseLine = (h: HouseSummary) => `${(h.status === 'ready' && h.answer?.title) || HOUSE_STATUS[h.status].label}: ${h.name ?? 'your listing'}`;

// ——— the page for one house ———

export const isOver = (job: Pick<HouseJob, 'done'>) => job.done.includes('ready');

export interface StoryLine {
  step: Step;
  state: 'done' | 'now' | 'next';
  text: string;
}

/** The job told as a story: what happened, what is happening, and what comes next. */
export function storyOf(job: HouseJob): StoryLine[] {
  return STEPS.map((step) => {
    const state = job.done.includes(step) ? 'done' : job.step === step ? 'now' : 'next';
    return { step, state, text: say(job, step, state) };
  });
}

function say(job: HouseJob, step: Step, state: StoryLine['state']): string {
  const pick = (done: string, now: string, next: string) => (state === 'done' ? done : state === 'now' && job.status === 'working' ? now : next);
  const town = job.records?.place.state === 'found' ? job.records.place.value.town : 'the town';
  switch (step) {
    case 'read': {
      const f = job.facts;
      return pick(f?.price && f.units.length ? `Read the listing: ${f.units.length} homes, asking ${usd(f.price.value)}` : 'Read the listing', 'Reading the listing', 'Read the listing');
    }
    case 'records': {
      const failed = Object.values(job.records ?? {}).filter((r) => r.state === 'couldnt').length;
      return pick(failed ? `Looked up the official records. ${failed} of 6 couldn’t be reached` : 'Looked up the official records', 'Looking up taxes, rents, sales, flood risk and mortgage rates', 'Look up the official records');
    }
    case 'rules':
      return pick(job.rules?.couldnt ? `Couldn’t read ${town}’s rent rules` : `Looked for ${town}’s rent rules`, `Reading ${town}’s rent rules`, 'Read the town’s rent rules');
    case 'sums':
      return pick('Worked out the numbers', 'Working out the numbers', 'Work out the numbers');
    case 'argue':
      return pick(job.against ? `${job.against.by} argued against buying it` : 'No AI could argue against it', 'Another AI is arguing against buying it', 'Another AI argues against buying it');
    case 'ready':
      return pick('Finished', 'Getting the answer ready', 'You get the answer');
  }
}

const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** Where a number made from several others came from: "listing and government figure". */
export function sourceOf(labels: Labels, keys: LabelKey[]): string {
  return and([...new Set(keys.map((k) => labels[k]?.source ?? 'estimate'))]);
}

/** "$310 left over" or "$1,240 short", so the sign is never the only clue. */
export const leftWords = (left: number) => (Math.round(left) < 0 ? `${usd(-left)} short` : `${usd(left)} left over`);

export interface MoneyRow {
  label: string;
  amount: number;
  source: string;
}

/** Everything that goes out in a month, biggest first. Lines at zero are left out. */
export function moneyOut(m: Month, labels: Labels, n: Numbers, name: CaseName): MoneyRow[] {
  const homes = n.homes.map((_, i) => i);
  // A bad year puts an estimated rise on top of these.
  const risen: LabelKey[] = name === 'expected' ? [] : [`case:${name}`];
  const rows: [string, number, LabelKey[]][] = [
    ['Mortgage', m.mortgage, ['ratePct']],
    ['Mortgage insurance', m.mortgageInsurance, ['mortgageInsurancePct']],
    ['Property tax', m.taxes, ['taxes', ...risen]],
    [n.floodInsurance ? 'House and flood insurance' : 'House insurance', m.insurance, n.floodInsurance ? ['insurance', 'floodInsurance'] : ['insurance']],
    ['Water and sewer', m.waterSewer, ['waterSewer']],
    ['Lights, heat and electricity you pay', m.utilities, n.utilitiesYouPayPct ? ['commonUtilities', ...homes.map((i): LabelKey => `utilities:${i}`)] : ['commonUtilities']],
    ['Repairs, set aside', m.repairs, ['repairs']],
    ['Empty or unpaid months', m.empty, [`case:${name}`]],
    ['Manager', m.manager, ['managerPct']],
    ['One big repair, spread over the year', m.surprise, [`case:${name}`]],
  ];
  return rows
    .filter(([, amount]) => Math.round(amount) !== 0)
    .map(([label, amount, keys]) => ({ label, amount, source: sourceOf(labels, keys) }))
    .sort((a, b) => b.amount - a.amount);
}

/** What goes wrong in a case, in words. Empty when nothing does. */
export function caseWords(c: CaseNumbers): string {
  const parts = [
    c.rentDropPct ? `rents fall ${c.rentDropPct}%` : '',
    c.emptyMonths ? `each home is empty or unpaid for ${c.emptyMonths === 0.5 ? 'two weeks' : `${c.emptyMonths} ${c.emptyMonths === 1 ? 'month' : 'months'}`}` : '',
    c.taxRisePct ? `property tax goes up ${c.taxRisePct}%` : '',
    c.costRisePct ? `other costs go up ${c.costRisePct}%` : '',
    c.surprise ? `there is one ${usd(c.surprise)} repair` : '',
  ].filter(Boolean);
  return and(parts);
}

/** The tax record shows fewer homes than the sums count rent for, and they haven't said that is fine. */
export function homesInDoubt(job: Pick<HouseJob, 'records' | 'homesConfirmed'>, n: Numbers): number | null {
  const tax = job.records?.tax;
  const onRecord = tax?.state === 'found' ? tax.value.homes : null;
  return onRecord !== null && onRecord < n.homes.length && !job.homesConfirmed ? onRecord : null;
}

export interface Gap {
  what: string;
  why: string;
  /** What the sums use in its place. */
  instead: string;
  /** The number to change, when there is one. */
  field?: LabelKey;
}

/** Everything that couldn't be looked up. "Looked and found nothing" isn't one of these. */
export function gapsIn(job: Pick<HouseJob, 'records' | 'rules' | 'labels'>, n: Numbers | null): Gap[] {
  const r = job.records;
  const gaps: Gap[] = [];
  const add = (looked: { state: string; why?: string } | undefined, what: string, instead: string, field?: LabelKey) => {
    if (looked?.state === 'couldnt') gaps.push({ what, why: looked.why!, instead, field });
  };
  const using = (k: LabelKey | LabelKey[], words: string) => `${words} (${sourceOf(job.labels, [k].flat())}).`;
  add(r?.place, 'The address on the map', 'Anything that depends on it couldn’t be looked up either.');
  add(r?.tax, 'The tax record', n ? using('taxes', `The sums use a tax bill of ${usd(n.taxes)} a year`) : '', 'taxes');
  add(r?.sales, 'Nearby sales', n?.salesCap != null ? using('salesCap', `The sums use ${usd(n.salesCap)} as the most they support`) : 'The price isn’t checked against nearby sales.', 'salesCap');
  add(r?.rents, 'The government rent figure', n ? using(n.homes.map((_, i): LabelKey => `rent:${i}`), `The sums use ${and(n.homes.map((h) => usd(rentReceived(h, n.utilitiesYouPayPct))))} a month in rent`) : '', 'rent:0');
  add(r?.flood, 'The flood map', n ? using('floodInsurance', n.floodInsurance ? `The sums count ${usd(n.floodInsurance)} a year for flood insurance` : 'The sums count nothing for flood insurance') : '', 'floodInsurance');
  add(r?.rate, 'Today’s average mortgage rate', n ? using('ratePct', `The sums use ${n.ratePct}%`) : '', 'ratePct');
  if (job.rules?.couldnt) gaps.push({ what: 'The town’s rent rules', why: job.rules.couldnt, instead: 'The sums never count on raising a rent.' });
  return gaps;
}

/** Houses side by side: ones that need them first, then the best answers. */
export function compare(houses: HouseSummary[]): HouseSummary[] {
  const rank = (h: HouseSummary) => (h.status === 'waiting' || h.status === 'paused' ? 0 : h.status === 'working' ? 1 : h.answer ? 2 + ['yes', 'only_if', 'cant_say', 'walk'].indexOf(h.answer.kind) : 6);
  return [...houses].sort((a, b) => rank(a) - rank(b) || (b.answer?.monthly ?? 0) - (a.answer?.monthly ?? 0) || b.updatedAt - a.updatedAt);
}

export { niceDate };
export const niceDay = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** How long ago a date was: "about 2 years ago", or "" when it is recent. */
export function howOld(iso: string, now = Date.now()): string {
  const months = Math.round((now - new Date(`${iso}T00:00:00`).getTime()) / (30.44 * 86_400_000));
  return months < 2 ? '' : months < 21 ? `about ${months} months ago` : `about ${Math.round(months / 12)} years ago`;
}

export const REASON_NAMES: Record<LimitReason, string> = { profit: 'your monthly target', cash: 'your cash', sales: 'nearby sales' };
