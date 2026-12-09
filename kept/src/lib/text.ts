/** Small text helpers shared by the citation check and de-duplication. */

/** Normalise a case name for comparison: lower case, unify "v."/"vs.", drop punctuation and filler words. */
export function normalizeCaseName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\bvs?\.?\b/g, " v ")
    .replace(/&/g, " and ")
    .replace(/\b(the|of|in re|matter|inc|llc|co|corp|corporation|company|et al|a|an)\b\.?/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = s.replace(/\s+/g, " ");
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/**
 * Fuzzy similarity of two case names, 0..1 (Sørensen–Dice over character bigrams of the normalised names).
 * The citation check treats ≥ 0.8 as a match (§8.1 step 5). If one name is a short form contained in the
 * other (e.g. "Brown" vs "Brown v. Board of Education"), the shorter name's coverage counts too.
 */
export function similarity(a: string, b: string): number {
  const x = normalizeCaseName(a);
  const y = normalizeCaseName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const A = bigrams(x);
  const B = bigrams(y);
  let overlap = 0;
  for (const [g, n] of A) overlap += Math.min(n, B.get(g) ?? 0);
  const total = [...A.values()].reduce((s, n) => s + n, 0) + [...B.values()].reduce((s, n) => s + n, 0);
  const dice = total ? (2 * overlap) / total : 0;
  // Short-form containment: "Smith v. Jones" inside "John Smith v. Jones Corp. of N.J."
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  const shortParties = short.split(" v ").map((p) => p.trim()).filter(Boolean);
  const contained = shortParties.length >= 2 && shortParties.every((p) => long.includes(p));
  return contained ? Math.max(dice, 0.9) : dice;
}
