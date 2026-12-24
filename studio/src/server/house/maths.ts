import {
  HOMES,
  YOUR_FIELDS,
  type Answer,
  type CaseName,
  type CaseNumbers,
  type CashNeeded,
  type Caution,
  type HomeNumbers,
  type HouseJob,
  type Label,
  type LabelKey,
  type Labels,
  type LimitReason,
  type ListingFacts,
  type Looked,
  type Month,
  type Numbers,
  type PlainField,
  type Records,
  type RentFigures,
  type Results,
  type Sale,
  type Verdict,
  type YourNumbers,
} from './types.js';

/**
 * Every sum behind "Buy a house or walk away". Pure code with no AI in it: the server, the page
 * and the spreadsheet's tests all use this one file, so they can't disagree.
 *
 * Lines marked "Judgement" are rules of thumb, not facts. Each one is only a starting number the
 * owner can change, and none of them is an offer from a bank or an insurer.
 *
 * All sums are for the first year and never count on raising a rent, which is also how they stay
 * right when a town limits rent rises or its rules couldn't be found.
 */

export const CASES: CaseName[] = ['expected', 'bad', 'worst'];
export const REASONS: LimitReason[] = ['profit', 'cash', 'sales'];

// ——— rules of thumb ———

/**
 * Judgement: the published average rate is for a buyer living in a one-home house. Lenders
 * usually add about a quarter point for a two-to-four-home house, and about three quarters when
 * the buyer won't live there.
 */
const RATE_ADDED = { living: 0.25, notLiving: 0.75 };
/** Judgement: the usual minimum down payment for two to four homes. Some loans accept less when the buyer lives there. */
const MIN_DOWN = { living: 5, notLiving: 25 };
/** Judgement: used only when today's average rate couldn't be looked up. */
const RATE_GUESS = 7;
/** Lenders charge mortgage insurance below this down payment. */
export const NO_INSURANCE_AT_PCT = 20;
/** Judgement: heat and electricity a month by bedrooms, 0 to 4, in an older New Jersey house. */
const UTILITIES = [100, 150, 200, 250, 300];
/** Judgement: when the government rent figure couldn't be looked up in New Jersey, the published ones for one Newark ZIP. */
const RENT_GUESS: RentFigures['byBeds'] = [1430, 1610, 1950, 2440, 2770];
/** Judgement: New Jersey bills are often about 2% of the price. Only used when no bill was found. */
const TAX_GUESS_PCT = 2;
/** Judgement: under half a percent of the price isn't a full year's tax in New Jersey. It is a new house's first bill, a discount that ends, or one quarter's bill. */
export const taxTooLow = (bill: number, price: number) => bill < price * 0.005;
/** Judgement: a rent over twice the government figure is more likely a mistake, such as a year's rent, than a lease. */
export const rentTooHigh = (rent: number, usual: number) => rent > usual * 2;
/** Judgement: insurance for a house with tenants, a year. */
const insuranceGuess = (homes: number) => 1200 + 700 * homes;
/** Judgement: flood insurance a year in a high-risk area, where lenders insist on it. */
const FLOOD_GUESS = 2500;
/** Judgement: water and sewer a month per home. In New Jersey the owner usually pays this. */
const WATER_PER_HOME = 65;
/** Judgement: repairs a month per home. Old houses eat more; an unknown age counts as old. */
const repairsPerHome = (yearBuilt: number | null) => (!yearBuilt || yearBuilt < 1940 ? 175 : yearBuilt < 1980 ? 150 : 110);
/**
 * Judgement: what a bad year and a really bad one look like. A New Jersey tax bill can jump after
 * a town-wide reassessment or once the town catches up with a sale, so tax rises are part of both.
 * Rents never go up to help.
 */
const CASE_START: Record<CaseName, CaseNumbers> = {
  expected: { rentDropPct: 0, emptyMonths: 0.5, taxRisePct: 0, costRisePct: 0, surprise: 0 },
  bad: { rentDropPct: 5, emptyMonths: 1.5, taxRisePct: 15, costRisePct: 10, surprise: 4000 },
  worst: { rentDropPct: 10, emptyMonths: 3, taxRisePct: 30, costRisePct: 20, surprise: 12_000 },
};

/** Offers are rounded down to a whole thousand. */
export const OFFER_STEP = 1000;
export const TOP_PRICE = 20_000_000;
/** Half a cent, so a price that meets a target exactly isn't lost to how computers store fractions. */
export const HALF_CENT = 0.005;
/** Judgement: sellers often take a little less, rarely more than 10% less. Beyond that the answer is to walk away. */
export const REACH_PCT = 10;
/** Judgement: one number with nothing behind it can be lived with. Two can't. */
export const MAX_GUESSES = 1;

// ——— names and limits, for the page, the spreadsheet and checking what is sent ———

export interface FieldRule {
  label: string;
  unit: '$' | '$ a month' | '$ a year' | '%' | 'years' | 'months' | 'bedrooms';
  min: number;
  max: number;
  /** What one tap of a stepper changes it by. */
  step: number;
  help?: string;
}
export const FIELDS: Record<PlainField, FieldRule> = {
  asking: { label: 'Asking price', unit: '$', min: 0, max: TOP_PRICE, step: 5000 },
  price: { label: 'Price you pay', unit: '$', min: 0, max: TOP_PRICE, step: 5000 },
  cash: { label: 'Cash you can put in', unit: '$', min: 0, max: TOP_PRICE, step: 5000 },
  downPct: { label: 'Down payment', unit: '%', min: 0, max: 100, step: 5, help: '100% means no mortgage.' },
  wantMonthly: { label: 'Least left over each month', unit: '$ a month', min: 0, max: 20_000, step: 50, help: 'Checked with every home rented.' },
  minDownPct: { label: 'Least down payment lenders accept', unit: '%', min: 0, max: 100, step: 1, help: 'If this is higher than your down payment, the sums use this.' },
  ratePct: { label: 'Mortgage rate', unit: '%', min: 0, max: 20, step: 0.125, help: 'An estimate, not an offer from a bank.' },
  years: { label: 'Mortgage length', unit: 'years', min: 5, max: 40, step: 5 },
  mortgageInsurancePct: { label: 'Mortgage insurance, a year', unit: '%', min: 0, max: 5, step: 0.1, help: `A share of the loan. Only charged when you put down less than ${NO_INSURANCE_AT_PCT}%.` },
  taxes: { label: 'Property tax', unit: '$ a year', min: 0, max: 200_000, step: 250 },
  insurance: { label: 'House insurance', unit: '$ a year', min: 0, max: 100_000, step: 100 },
  floodInsurance: { label: 'Flood insurance', unit: '$ a year', min: 0, max: 100_000, step: 100 },
  waterSewer: { label: 'Water and sewer', unit: '$ a month', min: 0, max: 10_000, step: 10 },
  commonUtilities: { label: 'Shared lights and heat', unit: '$ a month', min: 0, max: 10_000, step: 10 },
  repairs: { label: 'Repairs, set aside', unit: '$ a month', min: 0, max: 20_000, step: 25 },
  utilitiesYouPayPct: { label: 'Tenants’ heat and electricity you pay', unit: '%', min: 0, max: 100, step: 50, help: '0% when tenants pay, 50% when you pay the heat, 100% when you pay it all.' },
  managerPct: { label: 'Manager, as a share of the rent', unit: '%', min: 0, max: 30, step: 1, help: 'About 8% is common. 0% means you look after it yourself.' },
  buyingCostsPct: { label: 'Buying costs, as a share of the price', unit: '%', min: 0, max: 15, step: 0.5, help: 'Lawyer, title insurance, inspection and lender’s fees.' },
  repairsFirst: { label: 'Work needed straight away', unit: '$', min: 0, max: 2_000_000, step: 1000 },
  cushionMonths: { label: 'Months of bills kept in the bank', unit: 'months', min: 0, max: 24, step: 1, help: 'Mortgage, taxes and insurance. Kept, not spent. Lenders often ask to see it.' },
  salesCap: { label: 'Most that nearby sales support', unit: '$', min: 0, max: TOP_PRICE, step: 5000 },
};
export const HOME_FIELDS: Record<'beds' | 'rent' | 'utilities', FieldRule> = {
  beds: { label: 'Bedrooms', unit: 'bedrooms', min: 0, max: 10, step: 1 },
  rent: { label: 'Rent', unit: '$ a month', min: 0, max: 50_000, step: 25 },
  utilities: { label: 'Heat and electricity', unit: '$ a month', min: 0, max: 5000, step: 10 },
};
export const CASE_FIELDS: Record<keyof CaseNumbers, FieldRule> = {
  rentDropPct: { label: 'Rents fall by', unit: '%', min: 0, max: 100, step: 1 },
  emptyMonths: { label: 'Months each home is empty or unpaid', unit: 'months', min: 0, max: 12, step: 0.5 },
  taxRisePct: { label: 'Property tax goes up by', unit: '%', min: 0, max: 300, step: 5 },
  costRisePct: { label: 'Other costs go up by', unit: '%', min: 0, max: 300, step: 5 },
  surprise: { label: 'One big repair that year', unit: '$', min: 0, max: 500_000, step: 1000 },
};
export const CASE_LABELS: Record<CaseName, string> = { expected: 'Expected', bad: 'Bad year', worst: 'Worst case' };

/** Whole dollars in words the owner reads: "$1,250" or "-$80". */
export function usd(n: number): string {
  const r = Math.round(Math.abs(n));
  return `${n < 0 && r ? '-' : ''}$${r.toLocaleString('en-US')}`;
}

/** "Dec 27, 2024" from "2024-12-27". */
export const niceDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
/** "December 2024" from "2024-12-27". */
export const niceMonth = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

/** Checks numbers sent by the page and keeps only the known ones. Returns a plain sentence when something is off. */
export function readNumbers(raw: any): { numbers: Numbers } | { problem: string } {
  let problem = '';
  const read = (v: unknown, f: FieldRule, where = '') => {
    if (typeof v === 'number' && Number.isFinite(v) && v >= f.min && v <= f.max) return v;
    problem ||= `${f.label}${where} has to be a number from ${f.min.toLocaleString('en-US')} to ${f.max.toLocaleString('en-US')}.`;
    return 0;
  };
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.homes) || raw.homes.length < HOMES.min || raw.homes.length > HOMES.max) return { problem: `This is for houses with ${HOMES.min} to ${HOMES.max} homes.` };
  const plain = Object.fromEntries((Object.keys(FIELDS) as PlainField[]).map((k) => [k, k === 'salesCap' && raw[k] === null ? null : read(raw[k], FIELDS[k])])) as unknown as Record<PlainField, number>;
  const homes: HomeNumbers[] = raw.homes.map((h: any, i: number) => ({
    beds: h?.beds == null ? null : read(h.beds, HOME_FIELDS.beds, ` in home ${i + 1}`),
    rent: read(h?.rent, HOME_FIELDS.rent, ` for home ${i + 1}`),
    includesUtilities: h?.includesUtilities === true,
    utilities: read(h?.utilities, HOME_FIELDS.utilities, ` for home ${i + 1}`),
  }));
  const cases = Object.fromEntries(
    CASES.map((c) => [c, Object.fromEntries((Object.keys(CASE_FIELDS) as (keyof CaseNumbers)[]).map((k) => [k, read(raw.cases?.[c]?.[k], CASE_FIELDS[k], ` (${CASE_LABELS[c].toLowerCase()})`)]))]),
  ) as unknown as Numbers['cases'];
  const livingIn = raw.livingIn ?? null;
  if (livingIn !== null && !(Number.isInteger(livingIn) && livingIn >= 0 && livingIn < homes.length)) problem ||= 'Choose which home you will live in.';
  return problem ? { problem } : { numbers: { ...plain, homes, livingIn, cases } };
}

/** Today's average mortgage rate, when it could be looked up. */
export const averageRate = (records: Records | null) => (records?.rate.state === 'found' ? records.rate.value : null);

/**
 * The labels after a change: anything that is different now, or that they said is right as it is, is
 * "you typed". Loan terms that only followed from moving in or out keep their own label.
 * `left` says which of the saved homes were left out. Without it, the best match is used.
 */
export function relabel(job: Pick<HouseJob, 'labels' | 'records'> & { numbers: Numbers }, after: Numbers, confirmed: LabelKey[] = [], left: number[] = []): Labels {
  let start: { numbers: Numbers; labels: Labels } = job;
  if (left.length && after.homes.length === start.numbers.homes.length - left.length) {
    // From the last one back, so the others still have their saved places.
    for (const gone of [...left].sort((a, b) => b - a)) start = leaveOut(start.numbers, start.labels, gone, job.records);
  } else if (after.homes.length === start.numbers.homes.length - 1) {
    // The home left out is the one whose absence leaves the others looking most like they do now.
    const alike = start.numbers.homes.map((_, i) => job.numbers.homes.toSpliced(i, 1).filter((h, j) => JSON.stringify(h) === JSON.stringify(after.homes[j])).length);
    start = leaveOut(job.numbers, job.labels, alike.lastIndexOf(Math.max(...alike)), job.records);
  }
  if (after.livingIn !== start.numbers.livingIn) start = moveIn(start.numbers, start.labels, after.livingIn, averageRate(job.records));
  const { numbers: before, labels } = start;
  const out: Labels = { ...labels };
  const mark = (key: LabelKey, was: unknown, is: unknown) => {
    if (was !== is) out[key] = { source: 'you typed' };
  };
  for (const k of Object.keys(FIELDS) as PlainField[]) mark(k, before[k], after[k]);
  for (let i = 0; i < Math.max(before.homes.length, after.homes.length); i++) {
    const [was, is] = [before.homes[i], after.homes[i]];
    if (!is) for (const k of ['rent', 'beds', 'utilities'] as const) delete out[`${k}:${i}`];
    else for (const k of ['rent', 'beds', 'utilities'] as const) mark(`${k}:${i}`, was?.[k], is[k]);
    // The same amount means something else once it stops covering heat and electricity.
    if (is) mark(`rent:${i}`, was?.includesUtilities, is.includesUtilities);
  }
  for (const c of CASES) mark(`case:${c}`, JSON.stringify(before.cases[c]), JSON.stringify(after.cases[c]));
  for (const k of confirmed) if (out[k]) out[k] = { source: 'you typed' };
  return out;
}

// ——— the sums ———

/** The down payment really used: never under what lenders accept. 100 means no loan at all. */
export const downUsed = (n: Numbers) => Math.min(100, Math.max(n.downPct, n.minDownPct));

/** The same payment every month that clears the loan, with interest, by the last one. */
export function mortgagePayment(loan: number, ratePct: number, years: number): number {
  const months = years * 12;
  const r = ratePct / 100 / 12;
  return r === 0 ? loan / months : (loan * r) / (1 - (1 + r) ** -months);
}

/** Mortgage payment and mortgage insurance a month at a price. */
function loanCosts(n: Numbers, price: number) {
  const down = downUsed(n);
  const loan = price * (1 - down / 100);
  return { loan, mortgage: mortgagePayment(loan, n.ratePct, n.years), mortgageInsurance: down < NO_INSURANCE_AT_PCT ? (loan * n.mortgageInsurancePct) / 100 / 12 : 0 };
}

/**
 * The rent that reaches the owner. The government figure covers heat and electricity too, so when
 * tenants pay those themselves their share comes off; when the owner pays them it stays in, and the
 * cost is counted under utilities instead. Either way they are counted exactly once. A real lease
 * is what the tenant pays, so it is used as it is.
 */
export const rentReceived = (h: HomeNumbers, utilitiesYouPayPct: number) => (h.includesUtilities ? Math.max(0, h.rent - h.utilities * (1 - utilitiesYouPayPct / 100)) : h.rent);

/** One average month at a price. `living` leaves out the rent of the home they live in, and its heat and electricity, which they would pay anywhere. */
export function monthAt(n: Numbers, price: number, c: CaseNumbers, living: boolean): Month {
  const rented = n.homes.filter((_, i) => !(living && i === n.livingIn));
  const rent = rented.reduce((t, h) => t + rentReceived(h, n.utilitiesYouPayPct), 0) * (1 - c.rentDropPct / 100);
  const empty = (rent * c.emptyMonths) / 12;
  const manager = ((rent - empty) * n.managerPct) / 100;
  const { mortgage, mortgageInsurance } = loanCosts(n, price);
  const more = 1 + c.costRisePct / 100;
  const taxes = (n.taxes * (1 + c.taxRisePct / 100)) / 12;
  const insurance = ((n.insurance + n.floodInsurance) * more) / 12;
  const waterSewer = n.waterSewer * more;
  const utilities = (n.commonUtilities + rented.reduce((t, h) => t + (h.utilities * n.utilitiesYouPayPct) / 100, 0)) * more;
  const repairs = n.repairs * more;
  const surprise = c.surprise / 12;
  const costs = empty + manager + mortgage + mortgageInsurance + taxes + insurance + waterSewer + utilities + repairs + surprise;
  const left = rent - costs;
  // Empty months and the manager shrink along with the rent, so what is left is compared with the rent after both.
  const net = rent - empty - manager;
  const spent = cashAt(n, price).spent;
  return { rent, empty, manager, mortgage, mortgageInsurance, taxes, insurance, waterSewer, utilities, repairs, surprise, costs, left, rentCanFallPct: net > 0 ? (left / net) * 100 : null, yearlyReturnPct: spent > 0 ? ((left * 12) / spent) * 100 : null };
}

/** The cash needed on day one at a price. */
export function cashAt(n: Numbers, price: number): CashNeeded {
  const { mortgage, mortgageInsurance } = loanCosts(n, price);
  const down = (price * downUsed(n)) / 100;
  const buyingCosts = (price * n.buyingCostsPct) / 100;
  const spent = down + buyingCosts + n.repairsFirst;
  const cushion = n.cushionMonths * (mortgage + mortgageInsurance + (n.taxes + n.insurance + n.floodInsurance) / 12);
  return { down, buyingCosts, repairsFirst: n.repairsFirst, spent, cushion, total: spent + cushion };
}

/**
 * Whether a price passes each rule. Paying more never makes any of them easier, which is what lets
 * `highestPassing` search. The profit rule is judged with every home rented, even when they will
 * live in one: a home they live in brings in nothing, so the question is whether the house pays its
 * way on the same loan once they move out. What living there costs is shown next to it.
 */
const PASSES: Record<LimitReason, (n: Numbers, price: number) => boolean> = {
  profit: (n, price) => monthAt(n, price, n.cases.expected, false).left >= n.wantMonthly - HALF_CENT,
  cash: (n, price) => cashAt(n, price).total <= n.cash + HALF_CENT,
  sales: (n, price) => n.salesCap === null || price <= n.salesCap + HALF_CENT,
};

/** The highest whole thousand that passes: null when any price does, 0 when none does. Halves the gap each time, so about 15 tries. */
export function highestPassing(passes: (price: number) => boolean): number | null {
  if (passes(TOP_PRICE)) return null;
  if (!passes(0)) return 0;
  let low = 0;
  let high = TOP_PRICE / OFFER_STEP;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (passes(mid * OFFER_STEP)) low = mid;
    else high = mid;
  }
  return low * OFFER_STEP;
}

/** Everything the page shows, worked out from the numbers. */
export function workOut(n: Numbers): Results {
  const all = (living: boolean) => Object.fromEntries(CASES.map((c) => [c, monthAt(n, n.price, n.cases[c], living)])) as Results['rented'];
  const limits = Object.fromEntries(REASONS.map((r) => [r, highestPassing((p) => PASSES[r](n, p))])) as Results['limits'];
  const setBy = REASONS.filter((r) => limits[r] !== null).sort((a, b) => limits[a]! - limits[b]!)[0] ?? null;
  const rounded = setBy && limits[setBy];
  // Rounding down must not turn away an asking price that passes every rule, such as $599,900.
  const highestOffer = rounded !== null && n.asking > rounded && !failing(n, n.asking).length ? n.asking : rounded;
  return { loan: loanCosts(n, n.price).loan, downPct: downUsed(n), cash: cashAt(n, n.price), rented: all(false), living: n.livingIn === null ? null : all(true), limits, highestOffer, setBy };
}

/** The rules a price breaks. */
export const failing = (n: Numbers, price: number): LimitReason[] => REASONS.filter((r) => !PASSES[r](n, price));

// ——— the verdict ———

/** What the verdict has to know besides the numbers: things about the house, and which look-ups really worked. */
export interface Known {
  /** How many homes the tax record shows, or null when it doesn't say. */
  onRecord: number | null;
  /** They have said the town told them every home is legal. */
  confirmed: boolean;
  tax: Looked<unknown>['state'];
  sales: Looked<unknown>['state'];
  /** Outside New Jersey there are no tax records or nearby sales to look in. */
  outside: boolean;
  /** Why the tax record doesn't call it a house with one to four homes. */
  notAHouse: string | null;
  /** The listing describes a house nobody could move into without a lot of work first. */
  wrecked: boolean;
  /** Words in the listing that may mean work, but aren't on either list. */
  unclear: string | null;
  /** The month most of the nearby sales run up to, and whether that is over a year ago. */
  salesUpTo: string | null;
  salesOld: boolean;
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

// Judgement: words for a house that needs so much work that $0 for it would make the answer worthless.
const WRECKED = /(?<!\b(?:no|never|without) )\b((fire|smoke|flood|water|storm|structural)[- ]damaged?|burnt|burned|uninhabitable|unliv(e)?able|not (habitable|liv(e)?able)|condemned|shell|boarded|gut (job|rehab)|(total|full|complete) gut(?!\w)(?![- ]renovat(ed|ion (done|complete)))|contractor[’'s]* special|tear[- ]?down|knock[- ]?down|cash (only|buyers?|offers? only)|((needs?|needing|requires?|requiring|must be|has to be) [^.;]{0,30}(gut\w*|renovat\w+|rehab\w*|rebuil\w+)))\b|\bno (working )?(kitchens?|heat|plumbing|bathrooms?)\b(?! included)/i;
const FALLING = /(?<!\b(?:no|never|without) )\b(collaps\w+|cav(ed|ing)[- ]in|falling down|(black|toxic|severe|extensive) mold|mold throughout|stripped|(no|missing|open) (roof|stairs|windows|walls|electric\w*)|(roof|stairs|windows|kitchens?|heat|plumbing) (is |are )?(missing|gone)|unsafe (structure|to enter)|do not enter|structural (problems?|issues?|failure))\b/i;
/** Judgement: words for a house that needs some work. */
const WORN = /(?<!\b(?:no|never|without) )\b(mold|asbestos|lead paint|termites?|leak(s|ing|y)?|rot(ted|ten|ting)?|crack(s|ed|ing)?|sagging|water in (the )?basement|foundation (issues?|problems?|repairs?)|knob[- ]and[- ]tube|(buried|underground) oil tank|violations?|bring your (architect|contractor|tools|vision|imagination)|sweat equity)\b|\bas[- ]is\b|\b(needs?|needing|requires?|requiring)\b(?! (nothing|no)\b)|\btlc\b|\bhandyman|\bfixer|\binvestor[’'s]* special|\bdeferred maintenance/i;

/** Judgement: words that are clearly good news, or about tenants, parking and the like rather than the building. */
const FINE = /\b(new(er|ly)?|renovat\w+|updat\w+|upgrad\w+|remodel\w+|restored|fresh(ly)?|finished|excellent|good|great|well[- ](kept|maintained)|move[- ]in|turn[- ]?key|sound|solid|hardwood|needs? nothing|no \w+( \w+)?|tenants?|tenanted|leases?|month[- ]to[- ]month|occupied|vacant|empty|section 8|legal|permits?|certificate|parking|driveway|garage|yard|laundry|separate (meters|utilities)|metered|near|close to|walk to)\b/i;

/** What the listing says that is neither known to mean work nor clearly fine, so nobody is told "yes" without seeing it. */
export function unclear(facts: Pick<ListingFacts, 'condition'> | null): string | null {
  const odd = (facts?.condition ?? []).map((c) => c.value).filter((s) => !WRECKED.test(s) && !FALLING.test(s) && !WORN.test(s) && !FINE.test(s));
  return odd.length ? list(odd.slice(0, 2).map((s) => `“${s}”`)) : null;
}

/** What the listing itself says about work the house needs, in its own words. */
export function workNeeded(facts: Pick<ListingFacts, 'condition'> | null): { words: string; wrecked: boolean } | null {
  const said = (facts?.condition ?? []).map((c) => c.value);
  const bad = said.filter((s) => WRECKED.test(s) || FALLING.test(s));
  const all = [...bad, ...said.filter((s) => !bad.includes(s) && WORN.test(s))];
  return all.length ? { words: list(all.slice(0, 2).map((s) => `“${s}”`)), wrecked: bad.length > 0 } : null;
}

/**
 * The verdict, by these rules in this order:
 *  1. Can't say yet: the price, a rent or the tax bill is missing; every rent is a guess; or more than
 *     one of the rents, the tax bill, the mortgage rate and the work it needs is only a guess.
 *  2. Walk away: the highest price that passes all three rules (their monthly profit, their cash,
 *     nearby sales) is more than 10% under asking, or no price passes. Sales over a year old can't
 *     decide this on their own, because prices may have moved since.
 *  3. Can't say yet: something no price can settle is open. The tax record shows fewer homes than the
 *     sums count rent for, or says it isn't a house; the listing describes a wreck and nothing is
 *     counted for the work; or neither the tax record nor nearby sales could be looked up.
 *  4. Yes: the asking price passes all three rules. Only if: a price below it does.
 * Every other guess or failed look-up behind the answer is listed with it.
 */
export function judge(n: Numbers, labels: Labels, known: Partial<Known> = {}): Verdict {
  const say = (kind: Verdict['kind'], title: string, why: (string | false)[], cautions: Caution[] = []): Verdict => ({ kind, title, why: why.filter(Boolean).join(' '), missing: [], cautions, asksTown: false });
  const away = known.outside && `This house is outside New Jersey, so ${known.confirmed ? 'the tax record' : 'the tax record, the number of legal homes'} and nearby sales weren’t checked.`;
  const cant = (why: string, missing: string[], asksTown = false): Verdict => ({ ...say('cant_say', 'Can’t say yet', [away || '', why]), missing, asksTown });

  const missing = [
    ...(n.asking > 0 ? [] : ['the asking price']),
    ...n.homes.flatMap((h, i) => (rentReceived(h, n.utilitiesYouPayPct) > 0 ? [] : [`the rent for home ${i + 1}`])),
    ...(n.homes.length < HOMES.min ? ['how many homes there are'] : []),
    ...(n.taxes > 0 ? [] : ['the property tax']),
  ];
  if (missing.length) return cant(`This still needs ${list(missing)}.`, missing);
  const guessed = n.homes.flatMap((_, i) => (labels[`rent:${i}`]?.guess ? [i] : []));
  if (guessed.length === n.homes.length) return cant('Every rent here is a guess, and the rents are all the money coming in. Put in the real ones to get an answer.', ['the rents']);
  const guesses = [
    ...(guessed.length ? ['the rents'] : []),
    ...(labels.taxes?.guess ? ['the property tax'] : []),
    ...(labels.ratePct?.guess && downUsed(n) < 100 ? ['the mortgage rate'] : []),
    ...(labels.repairsFirst?.guess ? ['the work it needs'] : []),
  ];
  if (guesses.length > MAX_GUESSES) return cant(`Too much of this is guesswork: ${list(guesses)}. Put in the real numbers to get an answer.`, guesses);

  const at = workOut({ ...n, price: n.asking });
  const offer = at.highestOffer;
  const broken = failing(n, n.asking);
  const example = (k: PlainField) => labels[k]?.guess;
  const month = at.rented.expected.left;
  const upTo = known.salesUpTo ? `, going by sales up to ${known.salesUpTo}` : '';
  const problems = broken.map((r) =>
    r === 'profit'
      ? month < 0
        ? `it would lose about ${usd(-month)} a month with every home rented`
        : `only about ${usd(month)} a month would be left with every home rented, and you want at least ${usd(n.wantMonthly)}`
      : r === 'cash'
        ? `you would need about ${usd(at.cash.total)} in cash but ${example('cash') ? 'our example for you is' : 'have'} ${usd(n.cash)}`
        : `it is more than nearby sales support, which is about ${usd(n.salesCap!)}${upTo}`,
  );
  const wrong = `At the asking price of ${usd(n.asking)}, ${problems.length < 2 ? problems[0] : `${problems.slice(0, -1).join(', ')}, and ${problems.at(-1)}`}.`;
  const less = offer ? `It would have to come down to ${usd(offer)}, which is ${Math.round((1 - offer / n.asking) * 100)}% less.` : 'No price would fix that.';
  /** What an ordinary month and a bad year are like for them at a price. */
  const months = ({ living, rented }: Results) => {
    const [usual, bad] = [living?.expected.left ?? null, (living ?? rented).bad.left];
    const more = bad < 0 && `In a bad year you would add about ${usd(-bad)} a month.`;
    return usual === null ? more : usual < 0 ? `While you live there it costs you about ${usd(-usual)} a month, and about ${usd(-bad)} in a bad year.` : `Even while you live there, about ${usd(usual)} a month is left.${more ? ` ${more}` : ''}`;
  };
  const leaves = (r: Results) => `${Math.round(r.rented.expected.left) > 0 ? `about ${usd(r.rented.expected.left)} a month is left` : 'it only breaks even'} with every home rented, and it takes about ${usd(r.cash.total)} of ${example('cash') ? 'the' : 'your'} cash.`;

  // ——— what the answer rests on ———
  const homesUnknown = !known.confirmed && (known.outside || known.tax === 'couldnt' || known.tax === 'nothing' || (known.tax === 'found' && known.onRecord === null));
  const examples = [
    ...(example('cash') ? [`${usd(n.cash)} in cash`] : []),
    ...(example('downPct') ? [`${n.downPct}% down`] : []),
    ...(example('wantMonthly') ? [`${usd(n.wantMonthly)} left a month`] : []),
  ];
  const guessCautions: Caution[] = [
    ...(guessed.length ? [{ text: `The rent for ${guessed.length === 1 ? 'home' : 'homes'} ${list(guessed.map((i) => String(i + 1)))} is a guess. Put in the real one.`, field: `rent:${guessed[0]}` as const }] : []),
    ...(labels.taxes?.guess ? [{ text: `The property tax is a guess. ${labels.taxes.note ?? ''}`.trim(), field: 'taxes' as const }] : []),
    ...(guesses.includes('the mortgage rate') ? [{ text: 'The mortgage rate is a guess, because today’s average couldn’t be looked up.', field: 'ratePct' as const }] : []),
    ...(examples.length ? [{ text: `${list(examples)} ${examples.length === 1 ? 'is our example, not your number' : 'are our examples, not your numbers'}. Put in your own.`, field: 'cash' as const }] : []),
  ];
  const cautions: Caution[] = [
    ...(away ? [{ text: away }] : []),
    ...(homesUnknown && !known.outside
      ? [{ text: known.tax === 'found' ? 'The tax record doesn’t say how many homes are legal here, so check with the town.' : `${known.tax === 'nothing' ? 'No tax record matched this house' : 'The tax record couldn’t be looked up'}, so the number of legal homes isn’t checked. Ask the town.` }]
      : []),
    ...(labels.repairsFirst?.guess ? [{ text: labels.repairsFirst.note!, field: 'repairsFirst' as const }] : []),
    ...(known.unclear && !labels.repairsFirst?.guess && n.repairsFirst === 0 ? [{ text: `The listing says ${known.unclear}. If that means work, nothing is counted for it yet.`, field: 'repairsFirst' as const }] : []),
    ...guessCautions,
    ...(n.salesCap === null && !known.outside ? [{ text: known.sales === 'couldnt' ? 'Nearby sales couldn’t be looked up, so the price isn’t checked against them.' : 'There weren’t enough nearby sales to check the price against.', field: 'salesCap' as const }] : []),
    ...(labels.floodInsurance?.guess ? [{ text: labels.floodInsurance.note!, field: 'floodInsurance' as const }] : []),
  ];

  const reachable = (most: number | null) => most === null || most * 100 >= n.asking * (100 - REACH_PCT);
  const onlySales = !reachable(offer) && !!known.salesOld && reachable(workOut({ ...n, price: n.asking, salesCap: null }).highestOffer);
  // Anything not checked could only make a house to walk away from worse, so just the guesses are listed.
  if (broken.length && !reachable(offer) && !onlySales) return say('walk', 'Walk away', [wrong, less, months(at)], guessCautions);

  if (known.onRecord != null && known.onRecord < n.homes.length && !known.confirmed)
    return cant(`The tax record shows ${known.onRecord} ${known.onRecord === 1 ? 'home' : 'homes'}, but these sums count rent from ${n.homes.length}. Ask the town whether the extra ${n.homes.length - known.onRecord === 1 ? 'one is' : 'ones are'} legal first.`, ['whether every home is legal'], true);
  if (known.notAHouse && !known.confirmed) return cant(`${known.notAHouse} Ask the town whether all ${n.homes.length} homes are legal first.`, ['whether every home is legal'], true);
  if (labels.repairsFirst?.guess && known.wrecked) return cant(`${labels.repairsFirst.note} Get a price for it first, because it could change everything.`, ['what the work would cost']);
  if (known.tax === 'couldnt' && known.sales === 'couldnt' && !known.confirmed && n.salesCap === null)
    return cant(`${away ? '' : 'Neither the tax record nor nearby sales could be looked up, so nobody has checked how many homes are legal or what houses there sell for. '}Ask the town about the homes, or put in what nearby sales support.`, ['whether every home is legal', 'what nearby houses sell for'], true);

  if (broken.length) {
    const then = workOut({ ...n, price: offer! });
    return say('only_if', `Only if they’ll take ${usd(offer!)}`, [wrong, broken.includes('sales') && !!known.salesOld && 'Prices may have moved since then, so look for newer sales too.', `At ${usd(offer!)}, ${leaves(then)}`, months(then)], cautions);
  }
  // Null means nothing limits the price, so the asking price is as high as it is worth saying.
  return say('yes', `Yes, at or below ${usd(offer ?? n.asking)}`, [`At the asking price of ${usd(n.asking)}, ${leaves(at)}`, months(at)], cautions);
}

/** While the answer is "Can't say yet", a top price above asking would only invite a high bid on numbers nobody trusts. */
export const holdsBackOffer = (kind: Verdict['kind'], offer: number | null, asking: number) => kind === 'cant_say' && (offer === null || offer > asking);

type AnswerJob = Pick<HouseJob, 'numbers' | 'labels' | 'records' | 'homesConfirmed' | 'mismatches' | 'facts'>;

export function knownAbout({ numbers, labels, records: r, homesConfirmed, mismatches, facts }: AnswerJob, now = Date.now()): Partial<Known> {
  // A limit they typed themselves has no date.
  const upTo = r?.sales.state === 'found' && numbers && labels.salesCap?.source === 'tax record' ? nearbySales(r.sales.value, numbers.homes.length).upTo : null;
  return {
    onRecord: r?.tax.state === 'found' ? r.tax.value.homes : null,
    confirmed: homesConfirmed,
    tax: r?.tax.state,
    sales: r?.sales.state,
    outside: r?.place.state === 'found' && r.place.value.state !== 'NJ',
    notAHouse: mismatches.find((m) => m.about === 'kind')?.text ?? null,
    wrecked: !!workNeeded(facts)?.wrecked,
    unclear: unclear(facts),
    salesUpTo: upTo && niceMonth(upTo),
    salesOld: !!upTo && now - Date.parse(upTo) > 365 * 86_400_000,
  };
}

/** A saved job's results and verdict, worked out fresh each time so they always match its numbers. */
export function answerOf(job: AnswerJob): Answer | null {
  return job.numbers && { results: workOut(job.numbers), verdict: judge(job.numbers, job.labels, knownAbout(job)) };
}

// ——— nearby sales ———

export interface SalesView {
  /** Newest first. `odd` says why one doesn't look like an ordinary sale, and those aren't counted. */
  sales: (Sale & { odd: string | null; counted: boolean })[];
  cap: number | null;
  /** YYYY-MM-DD of the sales counted. Always shown: these records run well behind today. */
  newest: string | null;
  oldest: string | null;
  /** The newest, unless that is a stray one long after the rest. Then it is where the rest run up to. */
  upTo: string | null;
  /** One sentence on how the cap was found, or that there were too few. */
  words: string;
}

/** Judgement: how far back to look, from the newest sales on record rather than from today. */
const SALES_MONTHS = 24;
/** Judgement: fewer sales than this say nothing about a price. */
export const ENOUGH_SALES = 3;
/** Judgement: with fewer than this, "three in four" is just the dearest one, so the middle one is used. */
const SALES_FOR_SHARE = 4;

const middle = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return (s[Math.floor((s.length - 1) / 2)] + s[Math.ceil((s.length - 1) / 2)]) / 2;
};
/** The price that three in four of these are at or below, or the middle one of just a few. */
const support = (xs: number[]) => (xs.length < SALES_FOR_SHARE ? middle(xs) : [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.75) - 1]);
const monthsBefore = (iso: string, months: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - months, d)).toISOString().slice(0, 10);
};

/**
 * What nearby sales support for a house with this many homes. The cap is the price three in four
 * similar houses sold at or below, so it takes a dear one to beat it, not one freak sale.
 */
export function nearbySales(all: Sale[], homes: number): SalesView {
  // One property can be on several rows. Several properties with one date and price were sold together, for that much in all.
  const rows = [...new Map(all.filter((s) => s.homes > 0 && s.price > 0).map((s) => [`${s.date} ${s.price} ${s.address}`, s])).values()].sort((a, b) => b.date.localeCompare(a.date));
  const together = (s: Sale) => rows.some((o) => o !== s && o.date === s.date && o.price === s.price);
  const since = (first: Sale | undefined) => (first ? rows.filter((s) => s.date >= monthsBefore(first.date, SALES_MONTHS)) : []);
  // One new sale long after the rest mustn't push all of them out of reach.
  const newestOnly = since(rows[0]);
  const recent = newestOnly.length < ENOUGH_SALES ? since(rows[Math.min(ENOUGH_SALES, rows.length) - 1]) : newestOnly;
  const single = recent.filter((s) => !together(s));
  const usual = single.length ? middle(single.map((s) => s.price / s.homes)) : 0;
  // Judgement: under half, or over two and a half times, the usual price per home isn't an ordinary sale.
  const odd = (s: Sale) => (together(s) ? 'Sold with others for one price' : s.price / s.homes < usual / 2 || s.price / s.homes > usual * 2.5 ? 'Odd price' : null);
  const usable = recent.filter((s) => !odd(s));
  const same = usable.filter((s) => s.homes === homes);
  const counted = same.length >= ENOUGH_SALES ? same : usable.length >= ENOUGH_SALES ? usable : [];
  // With too few the same size, compare whole prices and prices per home, and trust the lower.
  const exact = !counted.length ? null : counted === same ? support(same.map((s) => s.price)) : Math.min(support(counted.map((s) => s.price)), support(counted.map((s) => s.price / s.homes)) * homes);
  const cap = exact && Math.floor(exact / OFFER_STEP) * OFFER_STEP;
  const newest = counted[0]?.date ?? null;
  const which = counted === same ? `sales of houses with ${homes} homes` : 'sales of two-to-four-family houses (adjusted for size)';
  return {
    sales: recent.map((s) => ({ ...s, odd: odd(s), counted: counted.includes(s) })),
    cap,
    newest,
    oldest: counted.at(-1)?.date ?? null,
    upTo: newest && counted[ENOUGH_SALES - 1].date < monthsBefore(newest, 12) ? counted[ENOUGH_SALES - 1].date : newest,
    words: !cap ? 'There were too few to say what a house like this sells for.' : counted.length < SALES_FOR_SHARE ? `The middle one of ${counted.length} ${which} was about ${usd(cap)}.` : `Three in four of ${counted.length} ${which} were at or below about ${usd(cap)}.`,
  };
}

// ——— the numbers it starts with ———

/** Estimated loan terms from today's average rate. Never an offer from a bank. */
export function loanTerms(living: boolean, average: { pct: number; date: string } | null): { ratePct: number; minDownPct: number; rateLabel: Label; downLabel: Label } {
  const added = living ? RATE_ADDED.living : RATE_ADDED.notLiving;
  const who = living ? 'live in one of the homes' : 'won’t live there';
  return {
    ratePct: Math.round(((average?.pct ?? RATE_GUESS) + added) * 1000) / 1000,
    minDownPct: living ? MIN_DOWN.living : MIN_DOWN.notLiving,
    rateLabel: average
      ? { source: 'estimate', note: `The average 30-year rate was ${average.pct}% on ${niceDate(average.date)} (government figure). Buyers who ${who} usually pay about ${added} more.` }
      : { source: 'estimate', note: 'Today’s average rate couldn’t be looked up.', guess: true },
    downLabel: { source: 'estimate', note: `What lenders usually ask of buyers who ${who}.` },
  };
}

/** Moves them in or out. The loan terms follow, unless they typed their own. */
export function moveIn(n: Numbers, labels: Labels, livingIn: number | null, average: { pct: number; date: string } | null): { numbers: Numbers; labels: Labels } {
  const t = loanTerms(livingIn !== null, average);
  const keep = (k: PlainField) => labels[k]?.source === 'you typed';
  return {
    numbers: { ...n, livingIn, ratePct: keep('ratePct') ? n.ratePct : t.ratePct, minDownPct: keep('minDownPct') ? n.minDownPct : t.minDownPct },
    labels: { ...labels, ...(keep('ratePct') ? {} : { ratePct: t.rateLabel }), ...(keep('minDownPct') ? {} : { minDownPct: t.downLabel }) },
  };
}

/**
 * Leaves one home out of the sums, such as one the town says isn't legal. Its costs stay, because the
 * space is still there to look after. Nearby sales are compared again with houses of the new size.
 */
export function leaveOut(n: Numbers, labels: Labels, gone: number, records: Records | null): { numbers: Numbers; labels: Labels } {
  const next: Labels = { ...labels };
  for (const k of ['rent', 'beds', 'utilities'] as const)
    for (let i = gone; i < n.homes.length; i++) {
      const later = labels[`${k}:${i + 1}`];
      if (later) next[`${k}:${i}`] = later;
      else delete next[`${k}:${i}`];
    }
  const homes = n.homes.toSpliced(gone, 1);
  const near = records?.sales.state === 'found' && labels.salesCap?.source !== 'you typed' ? salesLimit(records.sales.value, homes.length) : null;
  if (near) next.salesCap = near.label;
  const numbers = { ...n, homes, salesCap: near ? near.cap : n.salesCap };
  if (n.livingIn === gone) return moveIn(numbers, next, null, averageRate(records));
  return { numbers: { ...numbers, livingIn: n.livingIn !== null && n.livingIn > gone ? n.livingIn - 1 : n.livingIn }, labels: next };
}

/** What nearby sales allow, and the label that goes with it. Null means the sales couldn't be looked up. */
function salesLimit(sales: Sale[] | null, homes: number): { cap: number | null; label: Label } {
  const near = nearbySales(sales ?? [], homes);
  return {
    cap: near.cap,
    label: near.cap === null
      ? { source: 'estimate', note: sales ? 'There weren’t enough nearby sales to say.' : 'Nearby sales couldn’t be looked up.' }
      : { source: 'tax record', note: `${near.words} The newest was on ${niceDate(near.newest!)}, and prices may have moved since.` },
  };
}

/** The government rent figure for a number of bedrooms. Past four, 15% is added for each, as the government's own rule does. */
export const governmentRent = (byBeds: RentFigures['byBeds'], beds: number) => (beds <= 4 ? byBeds[Math.max(0, Math.round(beds))] : byBeds[4] * (1 + 0.15 * (beds - 4)));

/**
 * Turns what the listing says and what the records say into the numbers for the sums. Where two
 * sources disagree about the tax bill the higher one is used, so the answer is never too rosy.
 * Null while the price or the number of homes isn't known.
 */
export function startingNumbers(facts: ListingFacts, records: Records | null, you: YourNumbers): { numbers: Numbers; labels: Labels } | null {
  if (!facts.price || facts.units.length < HOMES.min || facts.units.length > HOMES.max) return null;
  const got = <K extends keyof Records>(k: K) => (records?.[k].state === 'found' ? (records[k] as { value: any }).value : null) as Extract<Records[K], { state: 'found' }>['value'] | null;
  const [place, tax, sales, figures, flood, average] = [got('place'), got('tax'), got('sales'), got('rents'), got('flood'), got('rate')];
  const labels: Labels = {};
  const from = (f: { source: Label['source']; fromPicture?: boolean; note?: string }, more?: string): Label => {
    const note = [f.fromPicture ? 'Read from your picture.' : '', f.note, more].filter(Boolean).join(' ');
    return { source: f.source, ...(note ? { note } : {}) };
  };
  const homesCount = facts.units.length;
  const price = facts.price.value;
  labels.asking = labels.price = from(facts.price);

  const utilitiesYouPayPct = { tenants: 0, heat: 50, all: 100 }[facts.utilities?.value ?? 'tenants'];
  labels.utilitiesYouPayPct = facts.utilities ? from(facts.utilities) : { source: 'estimate', note: 'The listing doesn’t say who pays, so this assumes the tenants do.' };

  const homes = facts.units.map((u, i): HomeNumbers => {
    const beds = u.beds?.value ?? null;
    if (u.beds) labels[`beds:${i}`] = from(u.beds);
    const utilities = UTILITIES[Math.min(4, Math.max(0, Math.round(beds ?? 2)))];
    labels[`utilities:${i}`] = { source: 'estimate' };
    const byBeds = figures?.byBeds ?? (place?.state === 'NJ' ? RENT_GUESS : null);
    const typical: HomeNumbers | null = byBeds && { beds, rent: Math.round(governmentRent(byBeds, beds ?? 2)), includesUtilities: true, utilities };
    const tooHigh = u.rent && u.rentKind !== 'hoped' && typical && rentTooHigh(u.rent.value, typical.rent);
    if (u.rent && u.rentKind !== 'hoped' && !tooHigh) {
      labels[`rent:${i}`] = from(u.rent);
      return { beds, rent: u.rent.value, includesUtilities: false, utilities };
    }
    // A hoped-for rent only counts when it is below the government figure.
    if (u.rent && !tooHigh && (!typical || u.rent.value <= rentReceived(typical, utilitiesYouPayPct))) {
      labels[`rent:${i}`] = { ...from(u.rent, 'The listing hopes for this. No tenant is paying it.'), ...(typical ? {} : { guess: true }) };
      return { beds, rent: u.rent.value, includesUtilities: false, utilities };
    }
    if (tooHigh) labels[`rent:${i}`] = { source: figures ? 'government figure' : 'estimate', note: `The listing says ${usd(u.rent!.value)} a month, over twice the usual rent, so the usual one is used. Ask to see the lease.`, guess: true };
    else labels[`rent:${i}`] = figures
      ? { source: 'government figure', note: `The government rent figure for ZIP ${figures.zip}, which covers heat and electricity too. A real lease may be higher or lower.${beds === null ? ' The bedrooms aren’t known, so this is for two.' : ''}`, ...(beds === null ? { guess: true } : {}) }
      : { source: 'estimate', note: 'The government rent figure couldn’t be looked up.', guess: true };
    return typical ?? { beds, rent: 0, includesUtilities: true, utilities };
  });

  const listed = facts.taxes?.value ?? 0;
  const recorded = tax?.taxes ?? 0;
  const bill = Math.max(listed, recorded);
  const low = bill > 0 && taxTooLow(bill, price);
  const taxes = bill && !low ? bill : Math.round((price * TAX_GUESS_PCT) / 100);
  const newest = sales?.map((s) => s.date).sort().at(-1);
  labels.taxes =
    !bill || low
      ? {
          source: 'estimate',
          guess: true,
          note: `${low ? `${recorded >= listed ? 'The tax record' : 'The listing'} says ${usd(bill)}, which is too low for a full year at this price` : records?.tax.state === 'found' ? 'The tax record doesn’t give a bill' : records?.tax.state === 'nothing' ? 'No tax record matched this house' : 'The tax record couldn’t be looked up'}, so this is ${TAX_GUESS_PCT}% of the price. Put in the real bill.`,
        }
      : recorded >= listed
        ? { source: 'tax record', note: `The latest bill in the state’s records, which run behind${newest ? ` (the newest sale in them nearby is from ${niceMonth(newest)})` : ''}. Ask for the current one.${listed && listed !== recorded ? ` The listing says ${usd(listed)}.` : ''}` }
        : from(facts.taxes!, recorded ? `The tax record says ${usd(recorded)}. The higher one is used.` : undefined);

  const yearBuilt = tax?.yearBuilt ?? facts.yearBuilt?.value ?? null;
  const near = salesLimit(sales, homesCount);
  const salesCap = near.cap;
  labels.salesCap = near.label;
  const noMap = records?.flood.state !== 'nothing' ? 'The flood map couldn’t be checked' : 'The flood map has nothing for this spot';
  labels.floodInsurance = !flood ? { source: 'estimate', note: `${noMap}, so nothing is counted for flood insurance.`, guess: true } : { source: 'estimate', note: flood.highRisk ? 'High flood risk on the government map, where lenders insist on it.' : 'Not in a high-risk flood area on the government map.' };
  for (const k of YOUR_FIELDS) labels[k] = you.examples?.includes(k) ? { source: 'estimate', note: 'Our example. Put in your own number.', guess: true } : { source: 'you typed' };
  for (const k of ['years', 'mortgageInsurancePct', 'insurance', 'waterSewer', 'commonUtilities', 'repairs', 'managerPct', 'buyingCostsPct', 'cushionMonths', 'case:expected', 'case:bad', 'case:worst'] as const) labels[k] = { source: 'estimate' };

  const work = workNeeded(facts);
  labels.repairsFirst = work ? { source: 'estimate', note: `The listing says ${work.words}, and nothing is counted for that work yet.`, guess: true } : { source: 'estimate', note: unclear(facts) ? 'Nothing is counted for work.' : 'Nothing is counted, because the listing doesn’t mention any work.' };

  // They would take an empty home, or else the one that gives up the least rent.
  const empty = facts.units.findIndex((u) => u.vacant);
  const cheapest = homes.reduce((best, h, i) => (h.rent < homes[best].rent ? i : best), 0);
  const numbers: Numbers = {
    asking: price,
    price,
    homes,
    livingIn: null,
    cash: you.cash,
    downPct: you.downPct,
    wantMonthly: you.wantMonthly,
    minDownPct: 0,
    ratePct: 0,
    years: 30,
    // Judgement: a middling charge for a buyer with ordinary credit.
    mortgageInsurancePct: 0.8,
    taxes,
    insurance: insuranceGuess(homesCount),
    floodInsurance: flood?.highRisk ? FLOOD_GUESS : 0,
    waterSewer: WATER_PER_HOME * homesCount,
    commonUtilities: 50,
    repairs: repairsPerHome(yearBuilt) * homesCount,
    utilitiesYouPayPct,
    managerPct: 0,
    // Judgement: about 3% in New Jersey. The seller, not the buyer, pays the state's transfer fees.
    buyingCostsPct: 3,
    repairsFirst: 0,
    cushionMonths: 3,
    salesCap,
    cases: structuredClone(CASE_START),
  };
  return moveIn(numbers, labels, you.living ? (empty >= 0 ? empty : cheapest) : null, average);
}
