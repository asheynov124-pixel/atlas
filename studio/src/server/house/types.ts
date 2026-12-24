/**
 * The shared contract for "Buy a house or walk away": the saved job, what the pages show, and the
 * JSON each endpoint takes and returns. Types and limits only, so the web app can import it.
 * Every sum is in ./maths.ts, which the server, the page and the tests all use.
 */

// ——— where a number came from ———

export type Source = 'tax record' | 'listing' | 'government figure' | 'you typed' | 'estimate';

/** Something the listing (or the owner) said. */
export interface Fact<T> {
  value: T;
  source: Extract<Source, 'listing' | 'you typed'>;
  /** The listing's own words, confirmed by code to be in the pasted text. */
  quote?: string;
  /** Read from a screenshot, so code couldn't confirm it. Shown as "read from your picture". */
  fromPicture?: boolean;
  /** How it was changed to fit, e.g. "The listing gives $2,453 a quarter." */
  note?: string;
}

/** Shown next to a number in the sums. */
export interface Label {
  source: Source;
  /** One plain sentence, e.g. "The listing says $9,800." */
  note?: string;
  /** Nothing was found to base it on. Too many of these on numbers that matter and the answer is "Can't say yet". */
  guess?: boolean;
}

/** One lookup. "Couldn't look" and "nothing there" are different answers and are never mixed up. */
export type Looked<T> =
  | { state: 'found'; value: T; at: number }
  /** `why` is only there when it isn't simply that the records were empty. */
  | { state: 'nothing'; why?: string; at: number }
  /** `why` is one plain sentence, e.g. "The flood map didn't answer." */
  | { state: 'couldnt'; why: string; at: number };

// ——— the job ———

/** The job is saved after every step, and a restart carries on from the first unfinished one. */
export type Step = 'read' | 'records' | 'rules' | 'sums' | 'argue' | 'ready';
export const STEPS: Step[] = ['read', 'records', 'rules', 'sums', 'argue', 'ready'];

export type JobStatus =
  | 'working'
  /** Waiting for an answer from the owner: see `question`. */
  | 'waiting'
  /** At the job's spending limit or the monthly one. Finished work is kept. */
  | 'paused'
  /** They pressed Stop. "Carry on" picks up where it left off. */
  | 'stopped'
  | 'failed'
  | 'ready';

export const LIMIT_USD = { default: 1, min: 0.25, max: 5 } as const;
/** After this many interruptions of the same step, the job stops and says so. */
export const MAX_INTERRUPTIONS = 3;
/** The page shrinks each picture to `longSide` before sending. `chars` is the most base64 one may be. */
export const PICTURES = { max: 6, longSide: 1600, chars: 2_000_000 } as const;
export const LISTING_CHARS = 30_000;
/** This is for two-to-four-family houses. */
export const HOMES = { min: 2, max: 4 } as const;

/** "Your numbers", remembered between houses. */
export interface YourNumbers {
  /** They will live in one of the homes. */
  living: boolean;
  cash: number;
  downPct: number;
  /** The least money left over each month they'd accept. */
  wantMonthly: number;
  /** The ones that are still our example and not a number of theirs. */
  examples?: YourField[];
}
export const YOUR_FIELDS = ['cash', 'downPct', 'wantMonthly'] as const;
export type YourField = (typeof YOUR_FIELDS)[number];
export const DEFAULT_YOU: YourNumbers = { living: false, cash: 150_000, downPct: 25, wantMonthly: 300, examples: [...YOUR_FIELDS] };

export interface HouseJob {
  id: string;
  /** The pasted text or link. Pictures are kept by the server; the page only needs how many there were. */
  listing: string;
  pictures: number;
  you: YourNumbers;
  status: JobStatus;
  /** The step under way or next, and the ones already finished. */
  step: Step | null;
  done: Step[];
  /** One plain sentence about what is happening or what happened. */
  message: string;
  question: Question | null;
  /** The live or latest run: progress comes from /api/runs/:id/events. */
  runId: string | null;
  /** Times the current step was cut off by a restart. */
  interruptions: number;
  limitUsd: number;
  /** Which limit paused it: this job's own, or the monthly one. */
  pausedBy: 'job' | 'month' | null;
  /** Estimate. */
  spentUsd: number;
  facts: ListingFacts | null;
  records: Records | null;
  rules: RentRules | null;
  /** What the sums use. The results and the verdict are never saved: `answerOf(job)` in maths.ts works them out. */
  numbers: Numbers | null;
  labels: Labels;
  /** They have said the town told them every home is legal. */
  homesConfirmed: boolean;
  /** What doesn't add up between the listing and the records. */
  mismatches: Mismatch[];
  against: Against | null;
  /** When `numbers` last changed. Later than `against.at` means the reasons were written about older numbers. */
  numbersAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export type Question =
  /** Something the sums can't do without is missing or unclear. One short form, prefilled with what was found. */
  | { kind: 'essentials'; text: string; found: Essentials }
  /** The link couldn't be read: paste the text or add screenshots. */
  | { kind: 'unreadable'; text: string }
  /** More than one property in the tax records fits the address. `id` goes back as `parcelId`; null there means "none of these". */
  | { kind: 'which_property'; text: string; choices: { id: string; label: string }[] };

export interface Essentials {
  address: string | null;
  price: number | null;
  /** One entry per home, with its number of bedrooms. */
  beds: (number | null)[];
}

export interface ListingFacts {
  address: Fact<string> | null;
  price: Fact<number> | null;
  homes: Fact<number> | null;
  /** One entry per home, in the listing's order. */
  units: ListedHome[];
  /** Who pays for heat and electricity: the tenants, the owner pays the heat, or the owner pays it all. */
  utilities: Fact<'tenants' | 'heat' | 'all'> | null;
  /** Dollars a year. */
  taxes: Fact<number> | null;
  yearBuilt: Fact<number> | null;
  /** Words about condition and anything else worth knowing, e.g. "sold as is", "new roof 2021". */
  condition: Fact<string>[];
}

export interface ListedHome {
  beds: Fact<number> | null;
  /** Dollars a month. */
  rent: Fact<number> | null;
  /** 'hoped' when the listing says projected, potential or market rent: no tenant is paying it. */
  rentKind: 'current' | 'hoped' | null;
  /** The listing says nobody lives there. */
  vacant: boolean;
  /** E.g. "Month to month". */
  lease: Fact<string> | null;
}

// ——— official records ———

export interface Records {
  place: Looked<Place>;
  tax: Looked<TaxRecord>;
  sales: Looked<Sale[]>;
  rents: Looked<RentFigures>;
  flood: Looked<Flood>;
  rate: Looked<Rate>;
}
export interface Place {
  /** As the Census Bureau writes it. */
  address: string;
  town: string;
  /** Two letters. Outside 'NJ' there are no tax records or nearby sales, and the page says so. */
  state: string;
  zip: string;
  lat: number;
  lon: number;
}
export interface TaxRecord {
  address: string;
  town: string;
  /** Four digits, used to keep searches inside one town. */
  townCode: string;
  county: string;
  /** Often missing. */
  homes: number | null;
  yearBuilt: number | null;
  /** The record's own shorthand, e.g. "2S-AL-G", and the lot, e.g. "25X100". */
  building: string | null;
  lot: string | null;
  /** Last year's bill in dollars. */
  taxes: number | null;
  /** What the town says it is worth for tax. Not a price. */
  assessed: number | null;
  /** Only a real sale: $1 and similar are left out. */
  lastSale: { date: string; price: number } | null;
}
export interface Sale {
  /** YYYY-MM-DD */
  date: string;
  price: number;
  homes: number;
  address: string;
  yearBuilt: number | null;
  taxes: number | null;
}
export interface RentFigures {
  zip: string;
  area: string;
  /** Monthly, including heat and electricity, for 0 to 4 bedrooms. */
  byBeds: [number, number, number, number, number];
}
export interface Flood {
  zone: string;
  highRisk: boolean;
  /** One plain sentence. */
  text: string;
}
export interface Rate {
  /** The average 30-year rate, in percent. */
  pct: number;
  /** YYYY-MM-DD */
  date: string;
}

/** What the town's own page says. Not legal advice; always shown with the link, the date and "check with the town". */
export interface RentRules {
  town: string;
  /** Whether rent rises are limited. 'unknown' means rents are treated as if they can't be raised. */
  limited: 'yes' | 'no' | 'unknown';
  /** Whether small houses the owner lives in are let off. */
  ownerExempt: 'yes' | 'no' | 'unknown';
  /** One or two plain sentences. */
  summary: string;
  /** Each quote was confirmed by code to be on the page. */
  quotes: { text: string; url: string; title: string; readAt: number }[];
  /** Set when the search or the pages couldn't be read, which isn't the same as finding no rules. */
  couldnt: string | null;
}

export interface Mismatch {
  /** 'kind': the tax record says it isn't a house with one to four homes. */
  about: 'homes' | 'taxes' | 'year' | 'rent' | 'kind' | 'town';
  /** One plain sentence saying both sides, e.g. "The tax record says 2 homes and the listing says 3." */
  text: string;
  serious: boolean;
}

export interface Against {
  /** The company that argued, e.g. "Gemini". Never the one that read the listing, unless `independent` is false. */
  by: string;
  independent: boolean;
  /** Up to three, strongest first. `basedOn` names the fact or number it rests on. */
  reasons: { text: string; basedOn: string }[];
  /** Five things to ask the seller. */
  questions: string[];
  /** What an inspector should look at in a house of this age. */
  inspect: string[];
  at: number;
}

// ——— the sums ———

export interface HomeNumbers {
  beds: number | null;
  /** Dollars a month. */
  rent: number;
  /** True for the government figure, which covers heat and electricity as well as the rent. */
  includesUtilities: boolean;
  /** What heat and electricity cost for this home each month, whoever pays. */
  utilities: number;
}

export type CaseName = 'expected' | 'bad' | 'worst';
/** What goes wrong in a year. The same sum is done three times with these. */
export interface CaseNumbers {
  rentDropPct: number;
  /** Months a year each rented home brings in nothing: empty, or not paying. */
  emptyMonths: number;
  taxRisePct: number;
  /** Insurance, water, utilities and repairs. */
  costRisePct: number;
  /** One big repair that year, in dollars. */
  surprise: number;
}

/** Everything the sums use. Plain numbers the page can change; FIELDS in maths.ts has each one's name and limits. */
export interface Numbers {
  /** What the seller wants. The verdict is about this. */
  asking: number;
  /** The price the monthly sums are done at. Starts as `asking`; the page can slide it. */
  price: number;
  homes: HomeNumbers[];
  /** Which home they will live in (0 is the first), or null. */
  livingIn: number | null;
  cash: number;
  downPct: number;
  wantMonthly: number;
  /** The least most lenders accept. The sums use whichever is higher, this or `downPct`. */
  minDownPct: number;
  ratePct: number;
  years: number;
  /** Yearly, as a share of the loan. Only charged when less than 20% is put down. */
  mortgageInsurancePct: number;
  /** Dollars a year. */
  taxes: number;
  insurance: number;
  floodInsurance: number;
  /** Dollars a month for the whole house. */
  waterSewer: number;
  commonUtilities: number;
  repairs: number;
  /** The share of the homes' heat and electricity the owner pays: 0, 50 (just the heat) or 100. */
  utilitiesYouPayPct: number;
  managerPct: number;
  buyingCostsPct: number;
  /** Work needed before anyone can move in, in dollars. */
  repairsFirst: number;
  /** Months of the mortgage, taxes and insurance kept in the bank. */
  cushionMonths: number;
  /** The most that nearby sales support, or null when there were too few to say. */
  salesCap: number | null;
  cases: Record<CaseName, CaseNumbers>;
}
export type PlainField = Exclude<keyof Numbers, 'homes' | 'livingIn' | 'cases'>;
/** `rent:0` is the first home’s rent; `case:bad` covers everything in that case. */
export type LabelKey = PlainField | `rent:${number}` | `beds:${number}` | `utilities:${number}` | `case:${CaseName}`;
export type Labels = Partial<Record<LabelKey, Label>>;

/** One month, averaged over a year. Costs are positive; `left` is what stays in their pocket, or below zero what they add. */
export interface Month {
  /** If every rented home paid every month. */
  rent: number;
  /** Lost to empty or unpaid months. */
  empty: number;
  manager: number;
  mortgage: number;
  mortgageInsurance: number;
  taxes: number;
  /** House and flood insurance. */
  insurance: number;
  waterSewer: number;
  /** Shared lights and the like, plus any heat and electricity the owner pays for tenants. */
  utilities: number;
  repairs: number;
  surprise: number;
  /** Everything above except `rent`. */
  costs: number;
  left: number;
  /** How far rents can fall before nothing is left, in percent. Below zero: it already loses money. Null with no rent. */
  rentCanFallPct: number | null;
  /** A year of `left` as a percent of the cash spent buying. Null when no cash is spent. */
  yearlyReturnPct: number | null;
}

export interface CashNeeded {
  down: number;
  buyingCosts: number;
  repairsFirst: number;
  /** The three above: money that is gone. */
  spent: number;
  /** Kept in the bank, not spent. */
  cushion: number;
  /** spent + cushion */
  total: number;
}

export type LimitReason = 'profit' | 'cash' | 'sales';
/** The most each rule allows. Null: this rule sets no limit. 0: no price is low enough. */
export type Limits = Record<LimitReason, number | null>;

export interface Results {
  loan: number;
  /** The share really used, after the lenders' minimum. */
  downPct: number;
  cash: CashNeeded;
  /** Every home rented: before they move in, after they move out, or if they never live there. */
  rented: Record<CaseName, Month>;
  /** While they live in one home. Null when they won't. Leaves out their own heat and electricity. */
  living: Record<CaseName, Month> | null;
  limits: Limits;
  /** Null only when nothing limits the price at all. */
  highestOffer: number | null;
  /** The rule that sets the highest offer. */
  setBy: LimitReason | null;
}

export type VerdictKind = 'yes' | 'only_if' | 'walk' | 'cant_say';
export interface Verdict {
  kind: VerdictKind;
  /** "Yes, at or below $600,000". Always words, never just a colour. */
  title: string;
  /** One to four plain sentences. */
  why: string;
  /** For 'cant_say': what is needed, each a short phrase. */
  missing: string[];
  /** For the other answers: each guess and failed look-up it rests on. */
  cautions: Caution[];
  /** It waits on the town saying whether every home is legal. */
  asksTown: boolean;
}
export interface Caution {
  /** One or two plain sentences. */
  text: string;
  /** The number to put right, when there is one. */
  field?: LabelKey;
}
export interface Answer {
  results: Results;
  verdict: Verdict;
}

// ——— events and endpoints, all under /api/house ———

/** What a job's run sends on /api/runs/:id/events, besides the usual 'end'. */
export type HouseEvent =
  /** The job changed: fetch GET /:id again. */
  | { type: 'job'; step: Step | null; message: string }
  /** Estimate. */
  | { type: 'spend'; spentUsd: number };

export interface HouseSummary extends Pick<HouseJob, 'id' | 'status' | 'message' | 'spentUsd' | 'limitUsd' | 'createdAt' | 'updatedAt'> {
  /** The address once it is known. */
  name: string | null;
  /** Null until the sums are done. */
  answer: { kind: VerdictKind; title: string; asking: number; highestOffer: number | null; monthly: number; monthlyLiving: number | null } | null;
}

/** GET / */
export interface ListHousesResponse {
  houses: HouseSummary[];
  /** Theirs from last time, or DEFAULT_YOU. */
  you: YourNumbers;
}
export interface Picture {
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  /** Base64, without the "data:" part. */
  data: string;
}
/** POST /. Needs a listing, pictures or both. Remembers `you`. */
export interface StartHouseRequest {
  listing: string;
  pictures?: Picture[];
  you: YourNumbers;
  limitUsd?: number;
}
export interface StartHouseResponse {
  id: string;
}
/** POST /:id/continue: "Carry on", a higher limit, or the answer to the question being asked. */
export interface ContinueHouseRequest {
  limitUsd?: number;
  /** Answers 'essentials'. */
  essentials?: Essentials;
  /** Answers 'unreadable'. */
  listing?: string;
  pictures?: Picture[];
  /** Answers 'which_property'. Null: none of these. */
  parcelId?: string | null;
}
/** PUT /:id/numbers. No AI and no cost. Changed numbers are labelled "you typed". */
export interface SaveNumbersRequest {
  numbers: Numbers;
  /** Numbers they left as they are and said are right. They become "you typed" as well. */
  confirmed?: LabelKey[];
  /** Places, in the saved numbers, of homes that were left out. */
  left?: number[];
  homesConfirmed?: boolean;
}
/** POST /:id/sheet returns the .xlsx. With `numbers`, it is made from what is on the screen rather than what is saved. */
export interface SheetRequest {
  numbers?: Numbers;
  confirmed?: LabelKey[];
}
/** GET /:id, POST /:id/stop, POST /:id/continue and PUT /:id/numbers. DELETE /:id returns { ok: true }. */
export interface HouseResponse {
  house: HouseJob;
}
