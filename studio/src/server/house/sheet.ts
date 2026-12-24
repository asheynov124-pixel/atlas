import { sheetToXlsx } from '../docs/export.js';
import { numToCol, type CellData, type SheetData } from '../docs/formula.js';
import { answerOf, averageRate, CASE_FIELDS, CASE_LABELS, CASES, FIELDS, HALF_CENT, holdsBackOffer, knownAbout, loanTerms, nearbySales, niceDate, NO_INSURANCE_AT_PCT, OFFER_STEP, REACH_PCT, TOP_PRICE, type FieldRule } from './maths.js';
import type { CaseNumbers, HouseJob, Label, LabelKey, PlainField } from './types.js';

/**
 * The spreadsheet, with live formulas: change a shaded number and everything follows. The formulas
 * repeat the sums in maths.ts in Excel's own terms, and a test recalculates them to check they agree.
 */

type Cells = SheetData['cells'];
/** What the sheet needs from a job, so it can also be made from numbers that aren't saved yet. */
export type SheetJob = Pick<HouseJob, 'numbers' | 'labels' | 'records' | 'homesConfirmed' | 'facts' | 'rules' | 'against' | 'mismatches'>;

const USD = '$#,##0';
const CENTS = '$#,##0.00';
const PCT = '0.0##%';
const FORMAT: Record<FieldRule['unit'], string | undefined> = { $: USD, '$ a month': USD, '$ a year': USD, '%': PCT, years: undefined, months: undefined, bedrooms: undefined };
/** Text from a listing or a web page must never be read as a formula. */
const text = (s: string, o: Partial<CellData> = {}): CellData => ({ v: s.replace(/^[\s=+\-@]+/, ''), ...o });
const head = (s: string): CellData => ({ v: s, bold: true });

/** The sheets as plain cells, so tests can recalculate them. */
export function houseSheets(job: SheetJob): SheetData[] {
  const n = job.numbers!;
  const { verdict, results } = answerOf(job)!;
  const where = (label: Label | undefined) => ({ source: text(label?.source ?? 'estimate'), note: text(label?.note ?? '', { wrap: true }) });

  // ——— Numbers: everything that can be changed ———
  const N: Cells = { A1: head('Change any shaded number and the other sheets follow.') };
  'What,Number,Where it came from,Note'.split(',').forEach((t, i) => (N[`${numToCol(i + 1)}3`] = head(t)));
  const at = {} as Record<PlainField, string>;
  let row = 4;
  const firstHome = row + Object.keys(FIELDS).length + 2;
  /** Loan terms that only follow from living there move with "You live here?", as they do on the page. */
  const follows = (k: PlainField) => {
    if ((k !== 'ratePct' && k !== 'minDownPct') || job.labels[k]?.source === 'you typed') return null;
    const other = loanTerms(n.livingIn === null, averageRate(job.records))[k];
    const [living, not] = n.livingIn === null ? [other, n[k]] : [n[k], other];
    return `=IF(COUNTIF($H$${firstHome}:$H$${firstHome + n.homes.length - 1},"yes")>0,${living},${not})/100`;
  };
  for (const k of Object.keys(FIELDS) as PlainField[]) {
    const f = FIELDS[k];
    const from = where(job.labels[k]);
    const v = n[k];
    N[`A${row}`] = { v: `${f.label}${f.unit.startsWith('$ a') ? ` (${f.unit})` : f.unit === '%' ? '' : f.unit === '$' ? ' ($)' : ` (${f.unit})`}` };
    N[`B${row}`] = { v: follows(k) ?? (v === null ? 'Not known' : f.unit === '%' ? v / 100 : v), fmt: FORMAT[f.unit], input: true, align: 'right' };
    N[`C${row}`] = from.source;
    N[`D${row}`] = { v: [from.note.v || f.help, follows(k) ? 'It changes by itself with “You live here?” below, unless you type over it.' : ''].filter(Boolean).join(' '), wrap: true };
    at[k] = `Numbers!$B$${row++}`;
  }

  row++;
  'Home,Rent a month,Where it came from,Note,Bedrooms,Rent covers heat and electricity? (yes/no),Heat and electricity a month,You live here? (yes/no),Rent you receive,Heat and electricity you pay'.split(',').forEach((t, i) => (N[`${numToCol(i + 1)}${row}`] = { ...head(t), wrap: true }));
  const first = row + 1;
  n.homes.forEach((h, i) => {
    const r = ++row;
    const from = where(job.labels[`rent:${i}`]);
    Object.assign(N, {
      [`A${r}`]: { v: `Home ${i + 1}` },
      [`B${r}`]: { v: h.rent, fmt: USD, input: true },
      [`C${r}`]: from.source,
      [`D${r}`]: h.includesUtilities ? { v: `${from.note.v} When you type what a tenant really pays, change “Rent covers heat and electricity?” to no.`.trim(), wrap: true } : from.note,
      [`E${r}`]: { v: h.beds ?? 'Not known', align: 'right' },
      [`F${r}`]: { v: h.includesUtilities ? 'yes' : 'no', input: true, align: 'right' },
      [`G${r}`]: { v: h.utilities, fmt: USD, input: true },
      [`H${r}`]: { v: n.livingIn === i ? 'yes' : 'no', input: true, align: 'right' },
      [`I${r}`]: { v: `=IF(F${r}="yes",MAX(0,B${r}-G${r}*(1-${at.utilitiesYouPayPct})),B${r})`, fmt: CENTS },
      [`J${r}`]: { v: `=G${r}*${at.utilitiesYouPayPct}`, fmt: CENTS },
    } satisfies Cells);
  });
  const homes = (c: string) => `Numbers!$${c}$${first}:$${c}$${row}`;

  row += 2;
  N[`A${row}`] = head('What goes wrong');
  CASES.forEach((c, i) => (N[`${numToCol(i + 2)}${row}`] = head(CASE_LABELS[c])));
  const caseRow = {} as Record<keyof CaseNumbers, number>;
  for (const k of Object.keys(CASE_FIELDS) as (keyof CaseNumbers)[]) {
    const f = CASE_FIELDS[k];
    caseRow[k] = ++row;
    N[`A${row}`] = { v: f.label };
    CASES.forEach((c, i) => (N[`${numToCol(i + 2)}${row}`] = { v: f.unit === '%' ? n.cases[c][k] / 100 : n.cases[c][k], fmt: FORMAT[f.unit], input: true, align: 'right' }));
  }

  // ——— Sums: one column for each case, every home rented first and living there after ———
  const S: Cells = {};
  const loanRow = { down: 3, loan: 4, factor: 5, mortgage: 6, mi: 7, buying: 9, first: 10, spent: 11, cushion: 12, total: 13 };
  const put = (r: number, label: string, v: string, fmt = CENTS, bold = false) => Object.assign(S, { [`A${r}`]: { v: label, bold }, [`B${r}`]: { v, fmt, bold } });
  S.A1 = head('The loan and the cash');
  put(2, 'Down payment used', `=MIN(1,MAX(${at.downPct},${at.minDownPct}))`, PCT);
  put(loanRow.down, 'Down payment', `=${at.price}*B2`);
  put(loanRow.loan, 'Loan', `=${at.price}-B3`);
  put(loanRow.factor, 'Payment a month for each $1 borrowed', `=IF(${at.ratePct}=0,1/(${at.years}*12),(${at.ratePct}/12)/(1-(1+${at.ratePct}/12)^(-${at.years}*12)))`, '0.00000000');
  put(loanRow.mortgage, 'Mortgage payment a month', '=B4*B5');
  put(loanRow.mi, 'Mortgage insurance a month', `=IF(B2<${NO_INSURANCE_AT_PCT / 100},B4*${at.mortgageInsurancePct}/12,0)`);
  put(loanRow.buying, 'Buying costs', `=${at.price}*${at.buyingCostsPct}`);
  put(loanRow.first, 'Work needed straight away', `=${at.repairsFirst}`);
  put(loanRow.spent, 'Cash spent', '=B3+B9+B10');
  put(loanRow.cushion, 'Cash kept in the bank', `=${at.cushionMonths}*(B6+B7+(${at.taxes}+${at.insurance}+${at.floodInsurance})/12)`);
  put(loanRow.total, 'Cash needed on day one', '=B11+B12', CENTS, true);

  const top = 16;
  S[`A${top - 1}`] = head('Every home rented');
  S[`E${top - 1}`] = head('While you live there (say “yes” next to a home in Numbers)');
  S[`A${top}`] = head('A month');
  const lines: [string, (p: (k: keyof CaseNumbers) => string, col: string, living: boolean) => string, string?][] = [
    ['Rent', (p, _c, l) => `=${l ? `SUMIF(${homes('H')},"no",${homes('I')})` : `SUM(${homes('I')})`}*(1-${p('rentDropPct')})`],
    ['Empty or unpaid months', (p, c) => `=${c}${top + 1}*${p('emptyMonths')}/12`],
    ['Manager', (_p, c) => `=(${c}${top + 1}-${c}${top + 2})*${at.managerPct}`],
    ['Mortgage', () => '=$B$6'],
    ['Mortgage insurance', () => '=$B$7'],
    ['Property tax', (p) => `=${at.taxes}*(1+${p('taxRisePct')})/12`],
    ['Insurance', (p) => `=(${at.insurance}+${at.floodInsurance})*(1+${p('costRisePct')})/12`],
    ['Water and sewer', (p) => `=${at.waterSewer}*(1+${p('costRisePct')})`],
    ['Shared lights, and heat and electricity you pay', (p, _c, l) => `=(${at.commonUtilities}+${l ? `SUMIF(${homes('H')},"no",${homes('J')})` : `SUM(${homes('J')})`})*(1+${p('costRisePct')})`],
    ['Repairs', (p) => `=${at.repairs}*(1+${p('costRisePct')})`],
    ['One big repair, spread over the year', (p) => `=${p('surprise')}/12`],
    ['All costs', (_p, c) => `=SUM(${c}${top + 2}:${c}${top + 11})`],
    ['Left over', (_p, c) => `=${c}${top + 1}-${c}${top + 12}`],
    ['How far rents can fall before nothing is left', (_p, c) => `=IF(${c}${top + 1}-${c}${top + 2}-${c}${top + 3}>0,${c}${top + 13}/(${c}${top + 1}-${c}${top + 2}-${c}${top + 3}),"No rent")`, '0.0%'],
    ['A year’s money left, as a share of the cash spent', (_p, c) => `=IF($B$11>0,${c}${top + 13}*12/$B$11,"No cash spent")`, '0.0%'],
  ];
  // Always there, so that typing "yes" next to a home works. With nobody living there both halves match.
  for (const living of [false, true])
    CASES.forEach((c, i) => {
      const col = numToCol(i + (living ? 5 : 2));
      const p = (k: keyof CaseNumbers) => `Numbers!$${numToCol(i + 2)}$${caseRow[k]}`;
      S[`${col}${top}`] = head(CASE_LABELS[c]);
      lines.forEach(([label, f, fmt], j) => {
        const bold = label === 'Left over';
        S[`A${top + 1 + j}`] = { v: label, bold };
        S[`${col}${top + 1 + j}`] = { v: f(p, col, living), fmt: fmt ?? CENTS, bold, align: 'right' };
      });
    });

  // The most each rule allows, solved directly: every line of both sums is a fixed part plus a part that grows with the price.
  const lim = top + 18;
  S[`A${lim}`] = head('The most you should pay');
  put(lim + 1, 'Mortgage and insurance a month for each $1 of price', `=(1-B2)*(B5+IF(B2<${NO_INSURANCE_AT_PCT / 100},${at.mortgageInsurancePct}/12,0))`, '0.00000000');
  put(lim + 2, 'Left over a month before the mortgage', `=B${top + 13}+B6+B7`);
  const spare = `(B${lim + 2}-${at.wantMonthly}+${HALF_CENT})`;
  const cashGrows = `(B2+${at.buyingCostsPct}+${at.cushionMonths}*B${lim + 1})`;
  const cashFree = `(${at.cash}+${HALF_CENT}-${at.repairsFirst}-${at.cushionMonths}*(${at.taxes}+${at.insurance}+${at.floodInsurance})/12)`;
  /** The exact price where a rule stops passing, given what is free to spend and how much each $1 of price uses up. */
  const solve = (free: string, grows: string) => `=IF(${grows}>0,IF(${free}/${grows}>=${TOP_PRICE},"No limit",MAX(0,${free}/${grows})),IF(${free}>=0,"No limit",0))`;
  const down = (x: string) => `INT(${x}/${OFFER_STEP})*${OFFER_STEP}`;
  S[`C${lim}`] = head('Before rounding');
  (
    [
      ['Most that leaves the monthly profit you want', solve(spare, `B${lim + 1}`)],
      ['Most that your cash covers', solve(cashFree, cashGrows)],
      ['Most that nearby sales support', `=IF(ISNUMBER(${at.salesCap}),${at.salesCap},"Not known")`],
    ] as const
  ).forEach(([label, exact], i) => {
    const r = lim + 3 + i;
    put(r, label, `=IF(ISNUMBER(C${r}),${down(`C${r}`)},C${r})`, USD);
    S[`B${r}`].align = 'right';
    S[`C${r}`] = { v: exact, fmt: CENTS, align: 'right' };
  });
  const limits = `C${lim + 3}:C${lim + 5}`;
  put(lim + 6, 'Highest offer', `=IF(COUNT(${limits})=0,"No limit",IF(${at.asking}<=MIN(${limits}),MAX(${at.asking},${down(`MIN(${limits})`)}),${down(`MIN(${limits})`)}))`, USD, true);
  const offer = `Sums!B${lim + 6}`;

  // ——— Answer ———
  const A: Cells = { A1: text(job.facts?.address?.value ?? 'Buy a house or walk away', { bold: true }) };
  // Sales over a year old can't turn "only if" into "walk away" on their own, unless another limit is typed in.
  const firm = `Sums!C${lim + 3}:C${lim + 4}`;
  const onlySales = knownAbout(job).salesOld ? `AND(${at.salesCap}=${n.salesCap},OR(COUNT(${firm})=0,${at.asking}<=MIN(${firm}),${down(`MIN(${firm})`)}*100>=${at.asking}*${100 - REACH_PCT}))` : 'FALSE';
  // "Can't say yet" rests on facts, not sums, so no formula can lift it.
  const live = `=IF(ISTEXT(${offer}),"Yes, at or below "&TEXT(${at.asking},"$#,##0"),IF(${at.asking}<=${offer},"Yes, at or below "&TEXT(${offer},"$#,##0"),IF(OR(${offer}*100>=${at.asking}*${100 - REACH_PCT},${onlySales}),"Only if they’ll take "&TEXT(${offer},"$#,##0"),"Walk away")))`;
  A.A2 = { v: verdict.kind === 'cant_say' ? verdict.title : live, bold: true };
  A.A3 = text([verdict.why, ...verdict.cautions.map((c) => c.text)].join(' '), { wrap: true });
  const answer: [string, string, string?][] = [
    ['Asking price', at.asking],
    [holdsBackOffer(verdict.kind, results.highestOffer, n.asking) ? 'Highest offer, only if these numbers are right' : 'Highest offer', offer],
    ['Price used in the sums below', at.price],
    ['Left over a month, every home rented', `Sums!B${top + 13}`],
    ['In a bad year', `Sums!C${top + 13}`],
    ['In the worst case', `Sums!D${top + 13}`],
    ...(n.livingIn === null ? [] : ([['Left over a month while you live there', `Sums!E${top + 13}`]] as [string, string][])),
    ['Cash needed on day one', `Sums!B${loanRow.total}`],
    ['How far rents can fall before nothing is left', `Sums!B${top + 14}`, '0.0%'],
    ['A year’s money left, as a share of the cash spent', `Sums!B${top + 15}`, '0.0%'],
  ];
  answer.forEach(([label, ref, fmt], i) => Object.assign(A, { [`A${i + 5}`]: { v: label }, [`B${i + 5}`]: { v: `=${ref}`, fmt: fmt ?? USD, align: 'right' } } satisfies Cells));
  A[`A${answer.length + 6}`] = { v: 'The sentence under the answer was written when this file was made. Rates and costs are estimates, not offers.', wrap: true };

  const out: SheetData[] = [
    { name: 'Answer', cells: A, colWidths: { A: 420, B: 130 } },
    { name: 'Numbers', cells: N, colWidths: { A: 290, B: 110, C: 140, D: 420, E: 90, F: 130, G: 130, H: 100, I: 110, J: 130 } },
    { name: 'Sums', cells: S, colWidths: { A: 360, B: 120, C: 120, D: 120, E: 120, F: 120, G: 120 } },
  ];

  // ——— Nearby sales and what to check, as plain lists ———
  const sales = job.records?.sales;
  const rows: CellData[][] =
    sales?.state === 'found'
      ? nearbySales(sales.value, n.homes.length).sales.map((s) => [{ v: niceDate(s.date) }, { v: s.price, fmt: USD }, { v: s.homes }, text(s.address), { v: s.odd ? `Not counted: ${s.odd.toLowerCase()}` : s.counted ? 'Counted' : 'Not counted: a different size' }])
      : [[text(sales?.state === 'couldnt' ? `Couldn’t look: ${sales.why}` : 'No sales were found nearby.')]];
  out.push(table('Nearby sales', 'These records run behind, so check the dates. They aren’t today’s prices.', ['Sold on', 'Price', 'Homes', 'Address', ''], rows, { A: 110, B: 110, C: 70, D: 240, E: 280 }));

  const { rules, against } = job;
  const checks: [string, string][] = [
    ...job.mismatches.map((m): [string, string] => ['Doesn’t add up', m.text]),
    ...(rules ? [['Town rent rules (check with the town)', rules.couldnt ?? rules.summary] as [string, string], ...rules.quotes.map((q): [string, string] => [`Read ${niceDate(new Date(q.readAt).toISOString().slice(0, 10))}: ${q.url}`, `“${q.text}”`])] : []),
    ...(against?.reasons.map((r): [string, string] => ['Reason not to buy', `${r.text} (${r.basedOn})`]) ?? []),
    ...(against?.questions.map((q): [string, string] => ['Ask the seller', q]) ?? []),
    ...(against?.inspect.map((q): [string, string] => ['For the inspector', q]) ?? []),
  ];
  if (checks.length) out.push(table('To check', '', ['About', ''], checks.map(([a, b]) => [text(a, { wrap: true }), text(b, { wrap: true })]), { A: 280, B: 640 }));
  return out;
}

function table(name: string, note: string, heads: string[], rows: CellData[][], colWidths: Record<string, number>): SheetData {
  const cells: Cells = { A1: { v: note } };
  heads.forEach((h, i) => (cells[`${numToCol(i + 1)}2`] = head(h)));
  rows.forEach((r, y) => r.forEach((c, x) => (cells[`${numToCol(x + 1)}${y + 3}`] = c)));
  return { name, cells, colWidths };
}

export const houseToXlsx = (job: SheetJob): Promise<Buffer> => sheetToXlsx({ sheets: houseSheets(job) }, job.facts?.address?.value ?? 'House');
