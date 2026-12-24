/** Checks an AI's reading against the text it read: a quote has to be there, and a number has to be in the quote. */

export const tidy = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―−]/g, '-').replace(/\s+/g, ' ').trim();

export const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Shortens at a space, so a number is never cut in half. */
export const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, s.lastIndexOf(' ', max))}…`);

/** The text's own words for a claimed quote, or null when it doesn't say that. "49,000" is not in "$649,000". */
export const findWords = (quote: unknown, text: string, shortest = 1): string | null => placeOf(quote, text, shortest)?.words ?? null;

/** The same, with where those words start in the tidied text. They can be there more than once. */
export function placeOf(quote: unknown, text: string, shortest = 1): { words: string; at: number } | null {
  if (typeof quote !== 'string') return null;
  const q = tidy(quote).replace(/^["'\s]+|["'\s]+$/g, '');
  if (q.length < shortest) return null;
  const all = tidy(text);
  const low = all.toLowerCase();
  for (let at = low.indexOf(q.toLowerCase()); at >= 0; at = low.indexOf(q.toLowerCase(), at + 1)) {
    const before = all.slice(Math.max(0, at - 2), at);
    const after = all.slice(at + q.length, at + q.length + 2);
    const cutBefore = /^[a-z0-9]/i.test(q) && (/[a-z0-9]$/i.test(before) || (/^\d/.test(q) && /\d[.,]$/.test(before)));
    const cutAfter = /[a-z0-9]$/i.test(q) && (/^[a-z0-9]/i.test(after) || (/\d$/.test(q) && /^[.,]\d/.test(after)));
    if (!cutBefore && !cutAfter) return { words: all.slice(at, at + q.length), at };
  }
  return null;
}

const WORDS: Record<string, number> = {
  studio: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  duplex: 2, triplex: 3, fourplex: 4, quadplex: 4, quadruplex: 4,
};
const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mm: 1e6, mil: 1e6, million: 1e6 };

/** Each number written in digits, and where it ends. */
const amountsIn = (text: string) => [...text.matchAll(/(\d{1,3}(?:,\d{3})+(?!\d)|\d+)(\.\d+)?(?:\s?(k|thousand|mm|mil|million|m)\b)?/gi)].map((m) => ({ v: Math.round(Number(m[1].replaceAll(',', '') + (m[2] ?? '')) * (SCALE[m[3]?.toLowerCase()] ?? 1) * 1000) / 1000, end: m.index + m[0].length }));

/** Every number in a piece of text, whether written "$649,000", "$649K", "1.2 million" or "three". */
export function numbersIn(text: string): number[] {
  const digits = amountsIn(text).map((a) => a.v);
  const words = [...text.toLowerCase().matchAll(/[a-z]+/g)].flatMap(([w]) => (w in WORDS ? [WORDS[w]] : []));
  return [...digits, ...words];
}

export type Period = 'week' | 'month' | 'quarter' | 'half' | 'year';
const PERIODS: [Period, string][] = [['week', 'week(?:ly)?|wk'], ['month', 'month(?:ly)?|mo'], ['quarter', 'quarter(?:ly)?|qtr'], ['half', 'half[- ]year(?:ly)?|semi-?annual(?:ly)?'], ['year', 'year(?:ly)?|yr|annual(?:ly)?|annum']];
const NEXT = PERIODS.map(([p, w]) => [p, new RegExp(`^\\s*[(,]?\\s*(?:is |are |paid |due |billed )?(?:\\/|per|an?|each|every)?\\s*(?:${w})\\b`, 'i')] as const);
const NAMED: [Period, RegExp][] = [['week', /\bweekly\b/i], ['month', /\bmonthly\b/i], ['quarter', /\bquarterly\b/i], ['half', /\bsemi-?annual/i], ['year', /(?<!semi-?)\b(yearly|annual(ly)?)\b(?! lease)/i]];

/** How often an amount is paid: from the words right after it, even just past the quote, or else the one period its quote names. */
export function periodOf(amount: number, quote: string, text: string): Period | null {
  const all = tidy(text);
  const at = all.indexOf(quote);
  const s = at < 0 ? quote : all.slice(at, at + quote.length + 24);
  for (const a of amountsIn(s)) if (a.v === amount && a.end <= quote.length) for (const [p, re] of NEXT) if (re.test(s.slice(a.end))) return p;
  const named = NAMED.filter(([, re]) => re.test(quote));
  return named.length === 1 ? named[0][0] : null;
}

/** Amounts in words that numbersIn can't read. "One" is left out because it is mostly not a number ("one big repair"). */
const VAGUE = /\b(hundreds?|thousands?|millions?|billions?|dozens?|half|halve[sd]?|doubl\w*|tripl(e|es|ed|ing)|twice|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/i;

/** "A quarter of the rent", but not "a third floor" or "a quarterly bill". */
const SHARE = /\b(quarters?|thirds|fourths|fifths|sixths|tenths|(a|an|one)[- ](third|fourth|fifth|sixth|eighth|tenth)(?= of\b| (less|more|lower|higher)\b|[.,;!?]|$))\b/i;
const DATE = /\b\d{4}-\d\d-\d\d\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4}\b/gi;
const shares = (s: string) => [...s.matchAll(/(\d[\d,]*(?:\.\d+)?)\s?(?:%|percent\b)/gi)].map((m) => Number(m[1].replaceAll(',', '')));

/**
 * True when a sentence uses a number that isn't in the material it was written from. The day of a
 * date there doesn't allow "27%", and a percentage has to be one there too.
 */
export function hasNewNumber(sentence: string, material: string): boolean {
  const dates: string[] = material.match(DATE) ?? [];
  const said = sentence.replace(DATE, (d) => (dates.includes(d) ? '' : d));
  const known = new Set(numbersIn(material.replace(DATE, (d) => d.match(/\d{4}/)![0])));
  const percents = new Set(shares(material));
  return VAGUE.test(said.replace(/\d[\d,.]*\s?(thousand|million)\b/gi, '0')) || SHARE.test(said) || shares(said).some((n) => !percents.has(n)) || numbersIn(said).some((n) => n !== 1 && !known.has(n));
}
