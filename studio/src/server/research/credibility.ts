/**
 * Source credibility. A transparent heuristic, shown to the user, not a black box:
 *   A — primary or authoritative (courts, legislatures, agencies, peer-reviewed venues, official docs)
 *   B — established secondary (major newsrooms, encyclopedias, recognised reference works)
 *   C — general web (company blogs, trade press, unknown sites)
 *   D — user-generated or low-accountability (forums, social, content farms)
 */
export type Tier = 'A' | 'B' | 'C' | 'D';

const A_HOSTS = [
  /\.gov$/,
  /\.mil$/,
  /\.gov\.[a-z]{2}$/,
  /(^|\.)njcourts\.gov$/,
  /(^|\.)uscourts\.gov$/,
  /(^|\.)supremecourt\.gov$/,
  /(^|\.)courtlistener\.com$/,
  /(^|\.)law\.cornell\.edu$/,
  /(^|\.)ecfr\.gov$/,
  /(^|\.)federalregister\.gov$/,
  /(^|\.)congress\.gov$/,
  /(^|\.)arxiv\.org$/,
  /(^|\.)ncbi\.nlm\.nih\.gov$/,
  /(^|\.)pubmed\.ncbi\.nlm\.nih\.gov$/,
  /(^|\.)nature\.com$/,
  /(^|\.)science\.org$/,
  /(^|\.)thelancet\.com$/,
  /(^|\.)nejm\.org$/,
  /(^|\.)jamanetwork\.com$/,
  /(^|\.)acm\.org$/,
  /(^|\.)ieee\.org$/,
  /(^|\.)springer\.com$/,
  /(^|\.)sciencedirect\.com$/,
  /(^|\.)who\.int$/,
  /(^|\.)oecd\.org$/,
  /(^|\.)worldbank\.org$/,
  /(^|\.)imf\.org$/,
  /(^|\.)europa\.eu$/,
  /(^|\.)un\.org$/,
  /(^|\.)sec\.gov$/,
  /(^|\.)semanticscholar\.org$/,
  /\.edu$/,
  /\.ac\.[a-z]{2}$/,
  /(^|\.)developer\.mozilla\.org$/,
  /(^|\.)docs\.python\.org$/,
  /(^|\.)nodejs\.org$/,
  /(^|\.)w3\.org$/,
  /(^|\.)ietf\.org$/,
];
const B_HOSTS = [
  /(^|\.)reuters\.com$/,
  /(^|\.)apnews\.com$/,
  /(^|\.)nytimes\.com$/,
  /(^|\.)wsj\.com$/,
  /(^|\.)washingtonpost\.com$/,
  /(^|\.)bbc\.(co\.uk|com)$/,
  /(^|\.)ft\.com$/,
  /(^|\.)bloomberg\.com$/,
  /(^|\.)economist\.com$/,
  /(^|\.)theguardian\.com$/,
  /(^|\.)npr\.org$/,
  /(^|\.)politico\.com$/,
  /(^|\.)axios\.com$/,
  /(^|\.)wikipedia\.org$/,
  /(^|\.)britannica\.com$/,
  /(^|\.)justia\.com$/,
  /(^|\.)findlaw\.com$/,
  /(^|\.)law360\.com$/,
  /(^|\.)americanbar\.org$/,
  /(^|\.)njsba\.com$/,
  /(^|\.)scotusblog\.com$/,
  /(^|\.)github\.com$/,
  /(^|\.)stackoverflow\.com$/,
  /(^|\.)techcrunch\.com$/,
  /(^|\.)arstechnica\.com$/,
  /(^|\.)theverge\.com$/,
  /(^|\.)wired\.com$/,
  /(^|\.)mckinsey\.com$/,
  /(^|\.)hbr\.org$/,
  /(^|\.)pewresearch\.org$/,
  /(^|\.)statista\.com$/,
];
const D_HOSTS = [
  /(^|\.)reddit\.com$/,
  /(^|\.)quora\.com$/,
  /(^|\.)medium\.com$/,
  /(^|\.)substack\.com$/,
  /(^|\.)x\.com$/,
  /(^|\.)twitter\.com$/,
  /(^|\.)facebook\.com$/,
  /(^|\.)tiktok\.com$/,
  /(^|\.)pinterest\.com$/,
  /(^|\.)answers\.com$/,
  /(^|\.)fandom\.com$/,
  /(^|\.)blogspot\.com$/,
  /(^|\.)wordpress\.com$/,
  /(^|\.)linkedin\.com$/,
  /(^|\.)youtube\.com$/,
];

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function credibility(url: string, kind?: string): { tier: Tier; reason: string } {
  const h = hostOf(url);
  if (kind === 'case') return { tier: 'A', reason: 'Court opinion (primary authority)' };
  if (kind === 'paper') return { tier: 'A', reason: 'Scholarly paper' };
  if (A_HOSTS.some((r) => r.test(h))) return { tier: 'A', reason: 'Primary or authoritative source' };
  if (B_HOSTS.some((r) => r.test(h))) return { tier: 'B', reason: 'Established secondary source' };
  if (D_HOSTS.some((r) => r.test(h))) return { tier: 'D', reason: 'User-generated or low-accountability platform' };
  return { tier: 'C', reason: 'General web source' };
}

export const TIER_WEIGHT: Record<Tier, number> = { A: 1, B: 0.8, C: 0.55, D: 0.3 };

export function tierPrior(tier: Tier) {
  return { A: 1.25, B: 1.1, C: 1, D: 0.75 }[tier];
}
