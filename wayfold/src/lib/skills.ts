// Finding a skill in the list the server sends.

export type SkillInfo = { id: string; name: string; blurb: string; group: string; pinned: boolean };

const GROUPS = ["Think & plan", "Write & voice", "Build apps", "Create & media", "Litigation"];
const place = (k: SkillInfo) => (k.pinned ? -1 : (GROUPS.indexOf(k.group) + GROUPS.length + 1) % (GROUPS.length + 1));

/** Best matches first. With nothing typed: your favourites, then group by group. */
export function searchSkills(skills: SkillInfo[], query: string): SkillInfo[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...skills].sort((a, b) => place(a) - place(b));
  const rank = (k: SkillInfo) => {
    const n = k.name.toLowerCase();
    if (n.startsWith(q)) return 0;
    if (n.split(/\s+/).some((w) => w.startsWith(q))) return 1;
    if (n.includes(q) || k.id.includes(q)) return 2;
    return `${k.blurb} ${k.group}`.toLowerCase().includes(q) ? 3 : 9;
  };
  return skills
    .map((k) => ({ k, r: rank(k) }))
    .filter((x) => x.r < 9)
    .sort((a, b) => a.r - b.r)
    .map((x) => x.k);
}

const SMALL = new Set("about after also been before does each from have help into just like make more need only over should some than that them then there these they this turn want what when where which will with would your".split(" "));
const wordsOf = (t: string) => new Set((t.toLowerCase().match(/[a-z]{4,}/g) ?? []).map((w) => w.replace(/(ing|ed|es|s)$/, "")).filter((w) => w.length > 2 && !SMALL.has(w)));

/** One skill that shares at least two words with what you're writing, or none. Litigation is never offered: you choose it yourself. */
export function suggestSkill(skills: SkillInfo[], text: string): SkillInfo | undefined {
  const said = wordsOf(text);
  let best: SkillInfo | undefined;
  let most = 1;
  for (const k of skills) {
    if (k.group === "Litigation") continue;
    const shared = [...wordsOf(`${k.name} ${k.blurb}`)].filter((w) => said.has(w)).length;
    if (shared > most) [best, most] = [k, shared];
  }
  return best;
}
