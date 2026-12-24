/**
 * A dependency-free spreadsheet formula engine, shared by the server (exports, AI checks)
 * and the browser grid. Excel semantics where it matters: operator precedence (unary minus
 * binds tighter than ^), 1900 date serials, criteria strings ("">5"", wildcards), approximate
 * VLOOKUP, error propagation, and cycle detection.
 */

// ——— values ———
export class FErr {
  constructor(public code: '#DIV/0!' | '#REF!' | '#NAME?' | '#VALUE!' | '#N/A' | '#NUM!' | '#CIRC!' | '#ERROR!') {}
  toString() {
    return this.code;
  }
}
export type Scalar = number | string | boolean | null | FErr;
export interface RangeVal {
  kind: 'range';
  rows: Scalar[][];
}
export type Value = Scalar | RangeVal;

export const isErr = (v: unknown): v is FErr => v instanceof FErr;
const isRange = (v: unknown): v is RangeVal => !!v && typeof v === 'object' && (v as any).kind === 'range';

export interface CellData {
  v: string | number | boolean | null;
  fmt?: string;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  /** Shaded in the Excel file as a number to change. */
  input?: boolean;
  wrap?: boolean;
}
export interface SheetData {
  name: string;
  cells: Record<string, CellData>;
  colWidths?: Record<string, number>;
}

// ——— addresses ———
export function colToNum(col: string): number {
  let n = 0;
  for (const ch of col.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}
export function numToCol(n: number): string {
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
export function parseAddr(a: string): { col: number; row: number } | null {
  const m = a.replace(/\$/g, '').match(/^([A-Za-z]{1,3})(\d{1,7})$/);
  if (!m) return null;
  return { col: colToNum(m[1]), row: Number(m[2]) };
}
export const addr = (col: number, row: number) => `${numToCol(col)}${row}`;

// ——— tokenizer ———
type Tok =
  | { t: 'num'; v: number; s: number; e: number }
  | { t: 'str'; v: string; s: number; e: number }
  | { t: 'id'; v: string; s: number; e: number }
  | { t: 'sheet'; v: string; s: number; e: number }
  | { t: 'op'; v: string; s: number; e: number };

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const s = i;
    if (/[0-9.]/.test(c) && /[0-9.]/.test(src[i + 1] ?? '') || /[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = src.slice(i).match(/^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/);
      if (m) {
        // A number immediately followed by letters/digits could be part of an identifier (e.g. 1:1 rows). Keep simple.
        i += m[0].length;
        toks.push({ t: 'num', v: Number(m[0]), s, e: i });
        continue;
      }
    }
    if (c === '"') {
      let v = '';
      i++;
      while (i < src.length) {
        if (src[i] === '"') {
          if (src[i + 1] === '"') {
            v += '"';
            i += 2;
            continue;
          }
          break;
        }
        v += src[i++];
      }
      if (src[i] !== '"') throw new FormulaSyntax('Unclosed string');
      i++;
      toks.push({ t: 'str', v, s, e: i });
      continue;
    }
    if (c === "'") {
      let v = '';
      i++;
      while (i < src.length) {
        if (src[i] === "'") {
          if (src[i + 1] === "'") {
            v += "'";
            i += 2;
            continue;
          }
          break;
        }
        v += src[i++];
      }
      i++;
      if (src[i] !== '!') throw new FormulaSyntax('Expected ! after quoted sheet name');
      i++;
      toks.push({ t: 'sheet', v, s, e: i });
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const m = src.slice(i).match(/^[A-Za-z_$][A-Za-z0-9_.$]*/)!;
      i += m[0].length;
      if (src[i] === '!') {
        i++;
        toks.push({ t: 'sheet', v: m[0], s, e: i });
      } else toks.push({ t: 'id', v: m[0], s, e: i });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>') {
      toks.push({ t: 'op', v: two, s, e: i + 2 });
      i += 2;
      continue;
    }
    if ('+-*/^&=<>(),:%;'.includes(c)) {
      toks.push({ t: 'op', v: c === ';' ? ',' : c, s, e: i + 1 });
      i++;
      continue;
    }
    throw new FormulaSyntax(`Unexpected character "${c}"`);
  }
  return toks;
}

export class FormulaSyntax extends Error {}

// ——— parser ———
type Node =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'ref'; sheet?: string; col: number; row: number }
  | { k: 'range'; sheet?: string; c1: number; r1: number; c2: number; r2: number }
  | { k: 'func'; name: string; args: Node[] }
  | { k: 'un'; op: string; a: Node }
  | { k: 'pct'; a: Node }
  | { k: 'bin'; op: string; l: Node; r: Node }
  | { k: 'name'; v: string };

const PREC: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new FormulaSyntax(`Expected "${v}"`);
    p++;
  };

  const refFrom = (id: string, sheet?: string): Node | null => {
    const a = parseAddr(id);
    if (!a) return null;
    return { k: 'ref', sheet, col: a.col, row: a.row };
  };

  function primary(): Node {
    const t = peek();
    if (!t) throw new FormulaSyntax('Unexpected end of formula');
    if (t.t === 'num') {
      p++;
      return { k: 'num', v: t.v };
    }
    if (t.t === 'str') {
      p++;
      return { k: 'str', v: t.v };
    }
    if (t.t === 'op' && t.v === '(') {
      p++;
      const e = expr(0);
      expect(')');
      return e;
    }
    if (t.t === 'op' && (t.v === '-' || t.v === '+')) {
      p++;
      // Excel: unary minus binds tighter than ^ but looser than %.
      const a = postfix(primary());
      return t.v === '-' ? { k: 'un', op: '-', a } : a;
    }
    let sheet: string | undefined;
    if (t.t === 'sheet') {
      sheet = t.v;
      p++;
    }
    const id = peek();
    if (!id || id.t !== 'id') {
      if (sheet && id?.t === 'num') {
        throw new FormulaSyntax('Row ranges are not supported');
      }
      throw new FormulaSyntax(`Unexpected token "${(id as any)?.v ?? ''}"`);
    }
    p++;
    const name = id.v;
    if (!sheet && isOp('(')) {
      p++;
      const args: Node[] = [];
      if (!isOp(')')) {
        for (;;) {
          if (isOp(',')) args.push({ k: 'str', v: '' }); // empty arg
          else args.push(expr(0));
          if (isOp(',')) {
            p++;
            continue;
          }
          break;
        }
      }
      expect(')');
      return { k: 'func', name: name.toUpperCase(), args };
    }
    const upper = name.toUpperCase();
    if (!sheet && (upper === 'TRUE' || upper === 'FALSE')) return { k: 'bool', v: upper === 'TRUE' };
    const ref = refFrom(name, sheet);
    if (isOp(':')) {
      p++;
      const t2 = peek();
      if (!t2 || t2.t !== 'id') throw new FormulaSyntax('Bad range');
      p++;
      const a = parseAddr(name);
      const b = parseAddr(t2.v);
      if (a && b) return { k: 'range', sheet, c1: Math.min(a.col, b.col), r1: Math.min(a.row, b.row), c2: Math.max(a.col, b.col), r2: Math.max(a.row, b.row) };
      // Whole-column range A:B
      const ca = name.replace(/\$/g, '');
      const cb = t2.v.replace(/\$/g, '');
      if (/^[A-Za-z]{1,3}$/.test(ca) && /^[A-Za-z]{1,3}$/.test(cb)) {
        const c1 = colToNum(ca);
        const c2 = colToNum(cb);
        return { k: 'range', sheet, c1: Math.min(c1, c2), r1: 1, c2: Math.max(c1, c2), r2: -1 };
      }
      throw new FormulaSyntax('Bad range');
    }
    if (ref) return ref;
    return { k: 'name', v: name };
  }

  function postfix(n: Node): Node {
    while (isOp('%')) {
      p++;
      n = { k: 'pct', a: n };
    }
    return n;
  }

  function expr(min: number): Node {
    let left = postfix(primary());
    for (;;) {
      const t = peek();
      if (!t || t.t !== 'op' || !(t.v in PREC)) break;
      const prec = PREC[t.v];
      if (prec < min) break;
      p++;
      // ^ is left-associative in Excel.
      const right = expr(prec + 1);
      left = { k: 'bin', op: t.v, l: left, r: right };
    }
    return left;
  }

  const n = expr(0);
  if (p < toks.length) throw new FormulaSyntax(`Unexpected "${(toks[p] as any).v}"`);
  return n;
}

// ——— coercion ———
function toNum(v: Scalar): number | FErr {
  if (isErr(v)) return v;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || v === '') return 0;
  const s = v.trim().replace(/,/g, '');
  const pct = s.endsWith('%');
  const n = Number(pct ? s.slice(0, -1) : s.replace(/^\$/, ''));
  if (s && Number.isFinite(n)) return pct ? n / 100 : n;
  return new FErr('#VALUE!');
}
function toStr(v: Scalar): string {
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return fmtGeneral(v);
  return String(v);
}
function toBool(v: Scalar): boolean | FErr {
  if (isErr(v)) return v;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (v === null) return false;
  const u = v.toUpperCase();
  if (u === 'TRUE') return true;
  if (u === 'FALSE') return false;
  return new FErr('#VALUE!');
}
function fmtGeneral(n: number) {
  if (Number.isInteger(n)) return String(n);
  const r = Number(n.toPrecision(12));
  return String(r);
}
function scalarOf(v: Value): Scalar {
  if (isRange(v)) {
    if (v.rows.length === 1 && v.rows[0].length === 1) return v.rows[0][0];
    return new FErr('#VALUE!');
  }
  return v;
}
function flat(vals: Value[]): Scalar[] {
  const out: Scalar[] = [];
  for (const v of vals) {
    if (isRange(v)) for (const r of v.rows) out.push(...r);
    else out.push(v);
  }
  return out;
}

// ——— dates (1900 system, Excel-compatible after 1900-03-01) ———
const EPOCH = Date.UTC(1899, 11, 30);
export function dateToSerial(y: number, m: number, d: number) {
  return Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 864e5);
}
export function serialToDate(serial: number) {
  return new Date(EPOCH + Math.floor(serial) * 864e5);
}
function nowSerial() {
  const n = new Date();
  return dateToSerial(n.getFullYear(), n.getMonth() + 1, n.getDate()) + (n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds()) / 86400;
}

// ——— formatting ———
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function formatDatePattern(serial: number, pat: string) {
  const d = serialToDate(serial);
  const Y = d.getUTCFullYear();
  const M = d.getUTCMonth() + 1;
  const D = d.getUTCDate();
  return pat
    .replace(/yyyy/gi, String(Y))
    .replace(/yy/gi, String(Y).slice(-2))
    .replace(/mmmm/gi, ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][M - 1])
    .replace(/mmm/gi, MONTHS[M - 1])
    .replace(/mm/gi, String(M).padStart(2, '0'))
    .replace(/(?<![a-z])m(?![a-z])/gi, String(M))
    .replace(/dd/gi, String(D).padStart(2, '0'))
    .replace(/(?<![a-z])d(?![a-z])/gi, String(D));
}
function formatNumberPattern(n: number, pat: string): string {
  let p = pat;
  const pct = p.includes('%');
  if (pct) n *= 100;
  const prefix = p.match(/^[^#0.,]*/)?.[0] ?? '';
  const suffix = p.match(/[^#0.,]*$/)?.[0] ?? '';
  const core = p.slice(prefix.length, p.length - suffix.length);
  const decimals = core.includes('.') ? core.split('.')[1].replace(/[^0#]/g, '').length : 0;
  const grouping = core.includes(',');
  const neg = n < 0;
  let s = Math.abs(n).toFixed(decimals);
  if (grouping) {
    const [i, f] = s.split('.');
    s = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? `.${f}` : '');
  }
  return `${neg ? '-' : ''}${prefix}${s}${suffix}`;
}
/** Format a computed value for display. `fmt` is a preset name or an Excel-like pattern. */
export function formatValue(v: Scalar, fmt?: string): string {
  if (isErr(v)) return v.code;
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'string') return v;
  switch (fmt) {
    case undefined:
    case '':
    case 'general':
      return fmtGeneral(v);
    case 'number':
      return formatNumberPattern(v, '#,##0.00');
    case 'integer':
      return formatNumberPattern(v, '#,##0');
    case 'currency':
      return formatNumberPattern(v, '$#,##0.00');
    case 'percent':
      return formatNumberPattern(v, '0.0%');
    case 'date':
      return formatDatePattern(v, 'mm/dd/yyyy');
    case 'text':
      return fmtGeneral(v);
    default:
      if (/[ymd]/i.test(fmt) && !/[#0]/.test(fmt)) return formatDatePattern(v, fmt);
      return formatNumberPattern(v, fmt);
  }
}

/** Excel number format string for a preset (used in XLSX export). */
export function excelNumFmt(fmt?: string): string | undefined {
  switch (fmt) {
    case undefined:
    case '':
    case 'general':
    case 'text':
      return undefined;
    case 'number':
      return '#,##0.00';
    case 'integer':
      return '#,##0';
    case 'currency':
      return '"$"#,##0.00';
    case 'percent':
      return '0.0%';
    case 'date':
      return 'mm/dd/yyyy';
    default:
      return fmt;
  }
}

// ——— criteria (SUMIF/COUNTIF) ———
function makeCriteria(crit: Scalar): (v: Scalar) => boolean {
  if (typeof crit === 'number' || typeof crit === 'boolean') return (v) => v === crit || (typeof v === 'string' && toNum(v) === crit);
  const s = toStr(crit);
  const m = s.match(/^(<=|>=|<>|<|>|=)?(.*)$/)!;
  const op = m[1] ?? '=';
  const rhs = m[2];
  const rn = rhs.trim() !== '' && Number.isFinite(Number(rhs)) ? Number(rhs) : null;
  const wild = /[*?]/.test(rhs) ? new RegExp(`^${rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i') : null;
  return (v) => {
    if (isErr(v)) return false;
    if (rn !== null && (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))))) {
      const n = Number(v);
      switch (op) {
        case '=':
          return n === rn;
        case '<>':
          return n !== rn;
        case '<':
          return n < rn;
        case '>':
          return n > rn;
        case '<=':
          return n <= rn;
        case '>=':
          return n >= rn;
      }
    }
    const sv = toStr(v);
    if (op === '=') return wild ? wild.test(sv) : sv.toLowerCase() === rhs.toLowerCase();
    if (op === '<>') return wild ? !wild.test(sv) : sv.toLowerCase() !== rhs.toLowerCase();
    if (rn !== null) return false;
    const c = sv.localeCompare(rhs, undefined, { sensitivity: 'base' });
    return op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0;
  };
}

function cmp(a: Scalar, b: Scalar): number {
  // Excel ordering: numbers < text < booleans; blanks compare as 0/"".
  const rank = (x: Scalar) => (typeof x === 'number' || x === null ? 0 : typeof x === 'string' ? 1 : 2);
  if (a === null && typeof b === 'string') a = '';
  if (b === null && typeof a === 'string') b = '';
  if (a === null) a = 0;
  if (b === null) b = 0;
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0;
  return Number(a) - Number(b);
}

function eq(a: Scalar, b: Scalar) {
  return cmp(a, b) === 0;
}

// ——— workbook ———
export interface Workbook {
  value(sheet: string, address: string): Scalar;
  display(sheet: string, address: string): string;
  evaluate(sheet: string, formula: string): Scalar;
  sheets: SheetData[];
}

export function createWorkbook(sheets: SheetData[]): Workbook {
  const byName = new Map(sheets.map((s) => [s.name.toLowerCase(), s]));
  const cache = new Map<string, Scalar>();
  const visiting = new Set<string>();
  const parsed = new Map<string, Node | FErr>();
  const maxRow = new Map<string, number>();

  const sheetOf = (name: string | undefined, current: SheetData): SheetData | null => (name ? (byName.get(name.toLowerCase()) ?? null) : current);

  const usedRows = (s: SheetData) => {
    let m = maxRow.get(s.name);
    if (m == null) {
      m = 0;
      for (const k of Object.keys(s.cells)) {
        const a = parseAddr(k);
        if (a && a.row > m) m = a.row;
      }
      maxRow.set(s.name, m);
    }
    return m;
  };

  function cellValue(s: SheetData, col: number, row: number): Scalar {
    const key = `${s.name}!${col},${row}`;
    if (cache.has(key)) return cache.get(key)!;
    if (visiting.has(key)) return new FErr('#CIRC!');
    const cell = s.cells[addr(col, row)];
    let out: Scalar;
    if (!cell || cell.v === null || cell.v === undefined || cell.v === '') out = null;
    else if (typeof cell.v === 'string' && cell.v.startsWith('=') && cell.v.length > 1) {
      visiting.add(key);
      try {
        out = evalFormula(s, cell.v.slice(1));
      } finally {
        visiting.delete(key);
      }
    } else if (typeof cell.v === 'string') {
      const t = cell.v.trim();
      // Plain numbers typed as text are numbers (like a spreadsheet does).
      out = t !== '' && /^[-+]?(\$)?[\d,]*\.?\d+(e[-+]?\d+)?%?$/i.test(t) ? (toNum(t) as number) : cell.v;
      if (/^(true|false)$/i.test(t)) out = t.toUpperCase() === 'TRUE';
    } else out = cell.v as Scalar;
    cache.set(key, out);
    return out;
  }

  function evalFormula(s: SheetData, src: string): Scalar {
    let node = parsed.get(src);
    if (!node) {
      try {
        node = parse(src);
      } catch {
        node = new FErr('#ERROR!');
      }
      parsed.set(src, node);
    }
    if (isErr(node)) return node;
    return scalarOf(ev(node, s));
  }

  function rangeVal(s: SheetData, c1: number, r1: number, c2: number, r2: number): RangeVal {
    const end = r2 === -1 ? Math.max(1, usedRows(s)) : r2;
    const rows: Scalar[][] = [];
    for (let r = r1; r <= end; r++) {
      const row: Scalar[] = [];
      for (let c = c1; c <= c2; c++) row.push(cellValue(s, c, r));
      rows.push(row);
    }
    return { kind: 'range', rows };
  }

  function ev(n: Node, s: SheetData): Value {
    switch (n.k) {
      case 'num':
        return n.v;
      case 'str':
        return n.v;
      case 'bool':
        return n.v;
      case 'name':
        return new FErr('#NAME?');
      case 'ref': {
        const sh = sheetOf(n.sheet, s);
        if (!sh) return new FErr('#REF!');
        return cellValue(sh, n.col, n.row);
      }
      case 'range': {
        const sh = sheetOf(n.sheet, s);
        if (!sh) return new FErr('#REF!');
        return rangeVal(sh, n.c1, n.r1, n.c2, n.r2);
      }
      case 'un': {
        const a = toNum(scalarOf(ev(n.a, s)));
        return isErr(a) ? a : -a;
      }
      case 'pct': {
        const a = toNum(scalarOf(ev(n.a, s)));
        return isErr(a) ? a : a / 100;
      }
      case 'bin': {
        const l = scalarOf(ev(n.l, s));
        const r = scalarOf(ev(n.r, s));
        if (isErr(l)) return l;
        if (isErr(r)) return r;
        if (n.op === '&') return toStr(l) + toStr(r);
        if (['=', '<>', '<', '>', '<=', '>='].includes(n.op)) {
          const c = cmp(l, r);
          return n.op === '=' ? c === 0 : n.op === '<>' ? c !== 0 : n.op === '<' ? c < 0 : n.op === '>' ? c > 0 : n.op === '<=' ? c <= 0 : c >= 0;
        }
        const a = toNum(l);
        const b = toNum(r);
        if (isErr(a)) return a;
        if (isErr(b)) return b;
        switch (n.op) {
          case '+':
            return a + b;
          case '-':
            return a - b;
          case '*':
            return a * b;
          case '/':
            return b === 0 ? new FErr('#DIV/0!') : a / b;
          case '^': {
            const r2 = Math.pow(a, b);
            return Number.isFinite(r2) ? r2 : new FErr('#NUM!');
          }
        }
        return new FErr('#ERROR!');
      }
      case 'func':
        return callFn(n.name, n.args, s);
    }
  }

  const num = (v: Value) => toNum(scalarOf(v));

  function nums(vals: Value[], countText = false): number[] | FErr {
    const out: number[] = [];
    for (const v of vals) {
      if (isRange(v)) {
        for (const row of v.rows)
          for (const x of row) {
            if (isErr(x)) return x;
            if (typeof x === 'number') out.push(x);
            else if (countText && typeof x === 'boolean') out.push(x ? 1 : 0);
          }
      } else {
        if (isErr(v)) return v;
        if (v === null) continue;
        const n = toNum(v);
        if (isErr(n)) return n;
        out.push(n);
      }
    }
    return out;
  }

  function lookupIndex(needle: Scalar, list: Scalar[], mode: number, reverse = false): number {
    // mode: 0 exact, -1 exact or next smaller, 1 exact or next larger, 2 wildcard
    const idxs = list.map((_, i) => i);
    if (reverse) idxs.reverse();
    if (mode === 2) {
      const m = makeCriteria(typeof needle === 'string' ? `=${needle}` : needle);
      return idxs.find((i) => m(list[i])) ?? -1;
    }
    let best = -1;
    for (const i of idxs) {
      const v = list[i];
      if (v === null) continue;
      const c = cmp(v, needle);
      if (c === 0) return i;
      if (mode === -1 && c < 0 && (best < 0 || cmp(v, list[best]) > 0)) best = i;
      if (mode === 1 && c > 0 && (best < 0 || cmp(v, list[best]) < 0)) best = i;
    }
    return mode === 0 ? -1 : best;
  }

  function approxSorted(needle: Scalar, list: Scalar[]): number {
    // Largest value <= needle in an ascending list (VLOOKUP/MATCH type 1).
    let found = -1;
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      if (v === null) continue;
      if (typeof v !== typeof needle && !(typeof needle === 'number' && typeof v === 'number')) continue;
      if (cmp(v, needle) <= 0) found = i;
      else break;
    }
    return found;
  }

  function callFn(name: string, argNodes: Node[], s: SheetData): Value {
    const lazy = (i: number): Value => (argNodes[i] ? ev(argNodes[i], s) : null);
    const has = (i: number) => i < argNodes.length;
    // Lazy functions first.
    switch (name) {
      case 'IF': {
        const c = toBool(scalarOf(lazy(0)));
        if (isErr(c)) return c;
        return c ? (has(1) ? lazy(1) : true) : has(2) ? lazy(2) : false;
      }
      case 'IFS': {
        for (let i = 0; i + 1 < argNodes.length; i += 2) {
          const c = toBool(scalarOf(lazy(i)));
          if (isErr(c)) return c;
          if (c) return lazy(i + 1);
        }
        return new FErr('#N/A');
      }
      case 'IFERROR': {
        const v = lazy(0);
        const sv = isRange(v) ? v : v;
        return isErr(sv) ? lazy(1) : v;
      }
      case 'IFNA': {
        const v = lazy(0);
        return isErr(v) && v.code === '#N/A' ? lazy(1) : v;
      }
    }
    const args = argNodes.map((a) => ev(a, s));
    const first = (i: number): Scalar => scalarOf(args[i] ?? null);
    const n = (i: number) => num(args[i] ?? null);
    const firstErr = (...xs: unknown[]) => xs.find(isErr) as FErr | undefined;

    switch (name) {
      case 'SUM': {
        const xs = nums(args);
        return isErr(xs) ? xs : xs.reduce((a, b) => a + b, 0);
      }
      case 'PRODUCT': {
        const xs = nums(args);
        return isErr(xs) ? xs : xs.reduce((a, b) => a * b, 1);
      }
      case 'AVERAGE': {
        const xs = nums(args);
        if (isErr(xs)) return xs;
        return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : new FErr('#DIV/0!');
      }
      case 'MEDIAN': {
        const xs = nums(args);
        if (isErr(xs)) return xs;
        if (!xs.length) return new FErr('#NUM!');
        const so = [...xs].sort((a, b) => a - b);
        const m = so.length >> 1;
        return so.length % 2 ? so[m] : (so[m - 1] + so[m]) / 2;
      }
      case 'MIN':
      case 'MAX': {
        const xs = nums(args);
        if (isErr(xs)) return xs;
        if (!xs.length) return 0;
        return name === 'MIN' ? Math.min(...xs) : Math.max(...xs);
      }
      case 'COUNT':
        return flat(args).filter((x) => typeof x === 'number').length;
      case 'COUNTA':
        return flat(args).filter((x) => x !== null && x !== '').length;
      case 'COUNTBLANK':
        return flat(args).filter((x) => x === null || x === '').length;
      case 'AND':
      case 'OR': {
        const bs: boolean[] = [];
        for (const x of flat(args)) {
          if (x === null) continue;
          const b = toBool(x);
          if (isErr(b)) return b;
          bs.push(b);
        }
        if (!bs.length) return new FErr('#VALUE!');
        return name === 'AND' ? bs.every(Boolean) : bs.some(Boolean);
      }
      case 'NOT': {
        const b = toBool(first(0));
        return isErr(b) ? b : !b;
      }
      case 'ROUND':
      case 'ROUNDUP':
      case 'ROUNDDOWN': {
        const x = n(0);
        const d = has(1) ? n(1) : 0;
        const e = firstErr(x, d);
        if (e) return e;
        const f = Math.pow(10, d as number);
        const v = (x as number) * f;
        const r = name === 'ROUND' ? Math.sign(v) * Math.round(Math.abs(v) + 1e-9) : name === 'ROUNDUP' ? Math.sign(v) * Math.ceil(Math.abs(v) - 1e-9) : Math.trunc(v);
        return r / f;
      }
      case 'INT': {
        const x = n(0);
        return isErr(x) ? x : Math.floor(x);
      }
      case 'ABS': {
        const x = n(0);
        return isErr(x) ? x : Math.abs(x);
      }
      case 'SQRT': {
        const x = n(0);
        if (isErr(x)) return x;
        return x < 0 ? new FErr('#NUM!') : Math.sqrt(x);
      }
      case 'POWER': {
        const a = n(0);
        const b = n(1);
        const e = firstErr(a, b);
        return e ?? Math.pow(a as number, b as number);
      }
      case 'MOD': {
        const a = n(0);
        const b = n(1);
        const e = firstErr(a, b);
        if (e) return e;
        if (b === 0) return new FErr('#DIV/0!');
        return (a as number) - (b as number) * Math.floor((a as number) / (b as number));
      }
      case 'SUMIF':
      case 'AVERAGEIF':
      case 'COUNTIF': {
        const range = args[0];
        if (!isRange(range)) return new FErr('#VALUE!');
        const test = makeCriteria(first(1));
        const sumRange = name !== 'COUNTIF' && args[2] && isRange(args[2]) ? (args[2] as RangeVal) : range;
        let total = 0;
        let count = 0;
        range.rows.forEach((row, r) =>
          row.forEach((v, c) => {
            if (!test(v)) return;
            count++;
            const sv = sumRange.rows[r]?.[c];
            if (typeof sv === 'number') total += sv;
          }),
        );
        if (name === 'COUNTIF') return count;
        if (name === 'SUMIF') return total;
        return count ? total / count : new FErr('#DIV/0!');
      }
      case 'SUMIFS':
      case 'COUNTIFS': {
        const isSum = name === 'SUMIFS';
        const target = isSum ? args[0] : null;
        const pairs: [RangeVal, (v: Scalar) => boolean][] = [];
        for (let i = isSum ? 1 : 0; i + 1 < args.length; i += 2) {
          const r = args[i];
          if (!isRange(r)) return new FErr('#VALUE!');
          pairs.push([r, makeCriteria(scalarOf(args[i + 1]))]);
        }
        if (!pairs.length) return new FErr('#VALUE!');
        let total = 0;
        let count = 0;
        pairs[0][0].rows.forEach((row, r) =>
          row.forEach((_, c) => {
            if (!pairs.every(([rg, t]) => t(rg.rows[r]?.[c] ?? null))) return;
            count++;
            const v = isRange(target) ? target.rows[r]?.[c] : null;
            if (typeof v === 'number') total += v;
          }),
        );
        return isSum ? total : count;
      }
      case 'SUMPRODUCT': {
        const ranges = args.filter(isRange) as RangeVal[];
        if (!ranges.length) return new FErr('#VALUE!');
        const a = ranges.map((r) => r.rows.flat());
        const len = a[0].length;
        if (a.some((x) => x.length !== len)) return new FErr('#VALUE!');
        let t = 0;
        for (let i = 0; i < len; i++) t += a.reduce((p, arr) => p * (typeof arr[i] === 'number' ? (arr[i] as number) : 0), 1);
        return t;
      }
      case 'VLOOKUP':
      case 'HLOOKUP': {
        const needle = first(0);
        const table = args[1];
        if (!isRange(table)) return new FErr('#REF!');
        const idx = n(2);
        if (isErr(idx)) return idx;
        const approx = has(3) ? toBool(first(3)) : true;
        if (isErr(approx)) return approx;
        const vertical = name === 'VLOOKUP';
        const keys = vertical ? table.rows.map((r) => r[0]) : table.rows[0];
        const i = approx ? approxSorted(needle, keys) : lookupIndex(needle, keys, 0);
        if (i < 0) return new FErr('#N/A');
        const out = vertical ? table.rows[i]?.[idx - 1] : table.rows[idx - 1]?.[i];
        return out === undefined ? new FErr('#REF!') : out;
      }
      case 'XLOOKUP': {
        const needle = first(0);
        const look = args[1];
        const ret = args[2];
        if (!isRange(look) || !isRange(ret)) return new FErr('#VALUE!');
        const mode = has(4) ? (n(4) as number) : 0;
        const search = has(5) ? (n(5) as number) : 1;
        const vertical = look.rows.length > 1 || look.rows[0].length === 1;
        const keys = vertical ? look.rows.map((r) => r[0]) : look.rows[0];
        const i = lookupIndex(needle, keys, mode, search === -1);
        if (i < 0) return has(3) && !(argNodes[3].k === 'str' && (argNodes[3] as any).v === '') ? first(3) : new FErr('#N/A');
        return vertical ? (ret.rows[i]?.[0] ?? new FErr('#REF!')) : (ret.rows[0]?.[i] ?? new FErr('#REF!'));
      }
      case 'INDEX': {
        const r = args[0];
        if (!isRange(r)) return new FErr('#VALUE!');
        let row = n(1);
        let col = has(2) ? n(2) : 1;
        const e = firstErr(row, col);
        if (e) return e;
        // Single row range with one index → column index.
        if (!has(2) && r.rows.length === 1) {
          col = row;
          row = 1;
        }
        const v = r.rows[(row as number) - 1]?.[(col as number) - 1];
        return v === undefined ? new FErr('#REF!') : v;
      }
      case 'MATCH': {
        const needle = first(0);
        const r = args[1];
        if (!isRange(r)) return new FErr('#N/A');
        const list = r.rows.length > 1 ? r.rows.map((x) => x[0]) : r.rows[0];
        const type = has(2) ? (n(2) as number) : 1;
        let i: number;
        if (type === 0) i = lookupIndex(needle, list, typeof needle === 'string' && /[*?]/.test(needle) ? 2 : 0);
        else if (type === 1) i = approxSorted(needle, list);
        else {
          // descending: smallest value >= needle
          i = -1;
          for (let k = 0; k < list.length; k++) {
            if (list[k] === null) continue;
            if (cmp(list[k], needle) >= 0) i = k;
            else break;
          }
        }
        return i < 0 ? new FErr('#N/A') : i + 1;
      }
      case 'CONCAT':
      case 'CONCATENATE': {
        const xs = flat(args);
        const e = xs.find(isErr);
        return e ?? xs.map(toStr).join('');
      }
      case 'TEXTJOIN': {
        const sep = toStr(first(0));
        const skip = toBool(first(1));
        const xs = flat(args.slice(2));
        const e = xs.find(isErr);
        if (e) return e;
        return xs.filter((x) => !(skip === true && (x === null || x === ''))).map(toStr).join(sep);
      }
      case 'TEXT': {
        const v = first(0);
        if (isErr(v)) return v;
        const f = toStr(first(1));
        const nv = toNum(v);
        return isErr(nv) ? toStr(v) : formatValue(nv, f);
      }
      case 'VALUE': {
        return toNum(first(0));
      }
      case 'LEN':
        return isErr(first(0)) ? first(0) : toStr(first(0)).length;
      case 'UPPER':
        return isErr(first(0)) ? first(0) : toStr(first(0)).toUpperCase();
      case 'LOWER':
        return isErr(first(0)) ? first(0) : toStr(first(0)).toLowerCase();
      case 'PROPER':
        return isErr(first(0)) ? first(0) : toStr(first(0)).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
      case 'TRIM':
        return isErr(first(0)) ? first(0) : toStr(first(0)).trim().replace(/ +/g, ' ');
      case 'LEFT':
      case 'RIGHT': {
        const t = first(0);
        if (isErr(t)) return t;
        const k = has(1) ? n(1) : 1;
        if (isErr(k)) return k;
        const str = toStr(t);
        return name === 'LEFT' ? str.slice(0, k) : k === 0 ? '' : str.slice(-k);
      }
      case 'MID': {
        const t = first(0);
        const st = n(1);
        const k = n(2);
        const e = firstErr(t, st, k);
        if (e) return e;
        return toStr(t).substr((st as number) - 1, k as number);
      }
      case 'SUBSTITUTE': {
        const t = toStr(first(0));
        return t.split(toStr(first(1))).join(toStr(first(2)));
      }
      case 'FIND':
      case 'SEARCH': {
        const needle = toStr(first(0));
        const hay = toStr(first(1));
        const i = name === 'FIND' ? hay.indexOf(needle) : hay.toLowerCase().indexOf(needle.toLowerCase());
        return i < 0 ? new FErr('#VALUE!') : i + 1;
      }
      case 'TODAY':
        return Math.floor(nowSerial());
      case 'NOW':
        return nowSerial();
      case 'DATE': {
        const y = n(0);
        const m = n(1);
        const d = n(2);
        const e = firstErr(y, m, d);
        if (e) return e;
        return dateToSerial(y as number, m as number, d as number);
      }
      case 'YEAR':
      case 'MONTH':
      case 'DAY':
      case 'WEEKDAY': {
        const x = n(0);
        if (isErr(x)) return x;
        const d = serialToDate(x);
        return name === 'YEAR' ? d.getUTCFullYear() : name === 'MONTH' ? d.getUTCMonth() + 1 : name === 'DAY' ? d.getUTCDate() : d.getUTCDay() + 1;
      }
      case 'EDATE': {
        const x = n(0);
        const m = n(1);
        const e = firstErr(x, m);
        if (e) return e;
        const d = serialToDate(x as number);
        return dateToSerial(d.getUTCFullYear(), d.getUTCMonth() + 1 + (m as number), d.getUTCDate());
      }
      case 'DAYS': {
        const a = n(0);
        const b = n(1);
        const e = firstErr(a, b);
        return e ?? Math.floor(a as number) - Math.floor(b as number);
      }
      case 'PMT':
      case 'FV':
      case 'PV': {
        const rate = n(0);
        const nper = n(1);
        const x = n(2); // pv for PMT/FV(pmt) — see below
        const y = has(3) ? n(3) : 0;
        const type = has(4) ? n(4) : 0;
        const e = firstErr(rate, nper, x, y, type);
        if (e) return e;
        const r = rate as number;
        const N = nper as number;
        const t = type as number;
        if (name === 'PMT') {
          const pv = x as number;
          const fv = y as number;
          if (r === 0) return -(pv + fv) / N;
          const f = Math.pow(1 + r, N);
          return (-(pv * f + fv) * r) / ((1 + r * t) * (f - 1));
        }
        if (name === 'FV') {
          const pmt = x as number;
          const pv = y as number;
          if (r === 0) return -(pv + pmt * N);
          const f = Math.pow(1 + r, N);
          return -(pv * f + (pmt * (1 + r * t) * (f - 1)) / r);
        }
        // PV
        const pmt = x as number;
        const fv = y as number;
        if (r === 0) return -(fv + pmt * N);
        const f = Math.pow(1 + r, N);
        return -(fv + (pmt * (1 + r * t) * (f - 1)) / r) / f;
      }
      case 'NPV': {
        const rate = n(0);
        if (isErr(rate)) return rate;
        const xs = nums(args.slice(1));
        if (isErr(xs)) return xs;
        return xs.reduce((acc, v, i) => acc + v / Math.pow(1 + (rate as number), i + 1), 0);
      }
      case 'ISBLANK':
        return first(0) === null;
      case 'ISNUMBER':
        return typeof first(0) === 'number';
      case 'ISTEXT':
        return typeof first(0) === 'string';
      case 'ISERROR':
        return isErr(first(0));
      case 'NA':
        return new FErr('#N/A');
      case 'PI':
        return Math.PI;
      case 'RAND':
        return Math.random();
    }
    return new FErr('#NAME?');
  }

  return {
    sheets,
    value(sheet, address) {
      const sh = byName.get(sheet.toLowerCase());
      const a = parseAddr(address);
      if (!sh || !a) return new FErr('#REF!');
      return cellValue(sh, a.col, a.row);
    },
    display(sheet, address) {
      const sh = byName.get(sheet.toLowerCase());
      const v = this.value(sheet, address);
      return formatValue(v, sh?.cells[address]?.fmt);
    },
    evaluate(sheet, formula) {
      const sh = byName.get(sheet.toLowerCase()) ?? sheets[0];
      return evalFormula(sh, formula.replace(/^=/, ''));
    },
  };
}

/**
 * Shift relative references in a formula (for fill-down / paste). `$A$1` stays put,
 * `A$1` shifts only its column, etc.
 */
export function shiftFormula(formula: string, dRow: number, dCol: number): string {
  if (!formula.startsWith('=')) return formula;
  const src = formula.slice(1);
  let toks: Tok[];
  try {
    toks = tokenize(src);
  } catch {
    return formula;
  }
  let out = '';
  let last = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.t !== 'id') continue;
    if (toks[i + 1]?.t === 'op' && toks[i + 1].v === '(') continue; // function name
    const m = t.v.match(/^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/);
    if (!m) continue;
    const col = m[1] ? m[2].toUpperCase() : numToCol(Math.max(1, colToNum(m[2]) + dCol));
    const row = m[3] ? m[4] : String(Math.max(1, Number(m[4]) + dRow));
    out += src.slice(last, t.s) + `${m[1]}${col}${m[3]}${row}`;
    last = t.e;
  }
  return '=' + out + src.slice(last);
}

/** Validate a formula's syntax without evaluating it. */
export function checkFormula(formula: string): string | null {
  try {
    parse(formula.replace(/^=/, ''));
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}
