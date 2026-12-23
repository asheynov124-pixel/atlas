import { getSecret } from '../secrets.js';

/**
 * Case-citation verification. The failure that ends careers — a brief citing a case that
 * doesn't exist, or a real citation attached to the wrong case name — is checked
 * mechanically against CourtListener's citation lookup, not by asking a model.
 */
const REPORTERS = [
  'U\\.S\\.',
  'S\\.\\s?Ct\\.',
  'L\\.\\s?Ed\\.(?:\\s?2d)?',
  'F\\.\\s?Supp\\.(?:\\s?(?:2d|3d))?',
  'F\\.(?:\\s?(?:2d|3d|4th))?',
  'N\\.J\\.\\s?Super\\.',
  'N\\.J\\.\\s?Tax',
  'N\\.J\\.',
  'A\\.(?:\\s?(?:2d|3d))?',
  'N\\.E\\.(?:\\s?(?:2d|3d))?',
  'N\\.W\\.(?:\\s?2d)?',
  'S\\.E\\.(?:\\s?2d)?',
  'S\\.W\\.(?:\\s?(?:2d|3d))?',
  'So\\.(?:\\s?(?:2d|3d))?',
  'P\\.(?:\\s?(?:2d|3d))?',
  'Cal\\.\\s?Rptr\\.(?:\\s?(?:2d|3d))?',
  'N\\.Y\\.S\\.(?:\\s?(?:2d|3d))?',
  'B\\.R\\.',
];
const CITE_RE = new RegExp(`\\b(\\d{1,4})\\s+(${REPORTERS.join('|')})\\s+(\\d{1,5})\\b`, 'g');

export interface CitationCheck {
  citation: string;
  claimedName?: string;
  status: 'verified' | 'not_found' | 'name_mismatch' | 'ambiguous' | 'unchecked';
  matchedName?: string;
  url?: string;
  note?: string;
}

export function findCitations(text: string): { citation: string; claimedName?: string }[] {
  const out: { citation: string; claimedName?: string }[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(CITE_RE)) {
    const citation = m[0].replace(/\s+/g, ' ');
    const before = text.slice(Math.max(0, (m.index ?? 0) - 140), m.index);
    const claimedName = caseNameBefore(before);
    const key = `${citation}|${claimedName ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ citation, claimedName });
  }
  return out;
}

/** The "X v. Y" case name immediately preceding a citation, if any. */
export function caseNameBefore(before: string): string | undefined {
  const clean = before.replace(/[*_]/g, '');
  const i = clean.lastIndexOf(' v. ');
  if (i < 0) return undefined;
  const p2 = clean.slice(i + 4).replace(/[,\s]+$/, '');
  if (!p2 || p2.length > 120 || /[.;:]\s+[A-Z][a-z]+\s/.test(p2.replace(/\b(Inc|Co|Corp|Ltd|Ins|Am|Bd|Dep't|Dept|Ass'n|Univ|Twp|Cnty|Mut|Nat'l|Sav|Fin|Educ)\./g, ''))) return undefined;
  const left = clean.slice(0, i);
  const m = left.match(/((?:[A-Z][\w.'&-]*|of|the|and|de|la|ex rel\.)(?:\s+(?:[A-Z][\w.'&-]*|of|the|and|de|la|&|ex rel\.)){0,6})$/);
  if (!m) return undefined;
  const p1 = m[1].replace(/^(?:See also|See|Cf\.|But see|Accord|In|Compare|E\.g\.,?)\s+/, '').trim();
  return p1 ? `${p1} v. ${p2}` : undefined;
}

function surnameTokens(name: string) {
  return name
    .toLowerCase()
    .replace(/\b(in re|ex rel\.?|et al\.?|inc\.?|llc|corp\.?|co\.?|the|of|state|new jersey|n\.j\.|united states|v\.)\b/g, ' ')
    .split(/[^a-z]+/)
    .filter((t) => t.length > 2);
}

export function namesAgree(claimed: string, actual: string) {
  const a = new Set(surnameTokens(actual));
  return surnameTokens(claimed).some((t) => a.has(t));
}

export async function verifyCitations(text: string, signal?: AbortSignal): Promise<CitationCheck[]> {
  const found = findCitations(text);
  if (!found.length) return [];
  const token = getSecret('courtlistener');
  try {
    const body = new URLSearchParams({ text: found.map((f) => `${f.claimedName ? f.claimedName + ', ' : ''}${f.citation}`).join('\n') });
    const res = await fetch('https://www.courtlistener.com/api/rest/v4/citation-lookup/', {
      method: 'POST',
      body,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...(token ? { authorization: `Token ${token}` } : {}) },
    });
    if (res.status === 401 || res.status === 403) {
      return found.map((f) => ({ ...f, status: 'unchecked', note: 'Add a free CourtListener token in Settings to verify case citations automatically.' }));
    }
    if (!res.ok) throw new Error(`CourtListener HTTP ${res.status}`);
    const rows: any[] = await res.json();
    return found.map((f) => {
      const norm = f.citation.replace(/\s+/g, ' ');
      const r = rows.find((x) => (x.normalized_citations ?? []).some((c: string) => c.replace(/\s+/g, ' ') === norm) || String(x.citation).replace(/\s+/g, ' ') === norm);
      if (!r) return { ...f, status: 'unchecked' as const, note: 'Not recognised by the citation parser' };
      if (r.status === 404 || !r.clusters?.length) return { ...f, status: 'not_found' as const, note: 'No case found at this citation — treat as unreliable until checked by hand.' };
      if (r.clusters.length > 1 && !f.claimedName) return { ...f, status: 'ambiguous' as const, note: 'Several cases share this citation.' };
      const c = r.clusters.find((cl: any) => !f.claimedName || namesAgree(f.claimedName, cl.case_name ?? '')) ?? r.clusters[0];
      const url = c.absolute_url ? `https://www.courtlistener.com${c.absolute_url}` : undefined;
      if (f.claimedName && !namesAgree(f.claimedName, c.case_name ?? '')) {
        return { ...f, status: 'name_mismatch' as const, matchedName: c.case_name, url, note: `This citation belongs to “${c.case_name}”, not “${f.claimedName}”.` };
      }
      return { ...f, status: 'verified' as const, matchedName: c.case_name, url };
    });
  } catch (e) {
    return found.map((f) => ({ ...f, status: 'unchecked' as const, note: `Lookup failed: ${(e as Error).message}` }));
  }
}
