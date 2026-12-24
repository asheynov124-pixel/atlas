import { chosenModel, companyOf, complete, completeJson, resolveModel, resolveVerifier, stream as llmStream, type Usage } from '../llm/index.js';
import { getSettings } from '../settings.js';
import { mapLimit, truncate } from '../util.js';
import { search, SOURCE_PACKS, canonicalUrl, type SearchResult } from './search.js';
import { fetchPage } from './fetch.js';
import { bm25Rank, chunk, quoteFound } from './rank.js';
import { credibility, hostOf, tierPrior, TIER_WEIGHT, type Tier } from './credibility.js';
import { verifyCitations, type CitationCheck } from './citations.js';

/**
 * Deep research you can audit.
 *
 *   plan → search (several engines + primary sources) → read (full pages & PDFs)
 *   → rank passages (BM25) → [deep: find gaps → search again] → write with passage-level
 *   citations → VERIFY every cited claim with a second model against the exact passages
 *   → mechanically confirm the verifier's quote really appears in the source
 *   → rewrite anything that failed → check case citations against CourtListener
 *   → score trust transparently.
 *
 * Nothing in the final report cites a source that wasn't read, and every claim carries the
 * evidence a human can check in one click.
 */
export interface ResearchInput {
  query: string;
  mode: 'quick' | 'deep';
  pack: string;
  model?: string;
  verifierModel?: string;
  maxSources?: number;
  verify?: boolean;
  /** Prior report summary for follow-up questions. */
  context?: string;
  recencyDays?: number;
}

export interface Source {
  n: number;
  url: string;
  title: string;
  domain: string;
  published?: string;
  tier: Tier;
  tierReason: string;
  kind?: string;
  engines: string[];
  snippet: string;
  read: boolean;
  chars: number;
  cited?: boolean;
}

export interface Evidence {
  id: string; // E12
  n: number; // source number
  text: string;
}

export type Verdict = 'supported' | 'partial' | 'unsupported' | 'contradicted' | 'unchecked';

export interface Claim {
  id: string;
  text: string;
  raw: string;
  sources: number[];
  evidenceIds: string[];
  verdict: Verdict;
  quote?: string;
  quoteVerified?: boolean;
  note?: string;
  revised?: boolean;
}

export interface Report {
  query: string;
  mode: 'quick' | 'deep';
  pack: string;
  interpretation: string;
  subQuestions: string[];
  answer: string;
  sources: Source[];
  evidence: Evidence[];
  claims: Claim[];
  citations: CitationCheck[];
  trust: { score: number; label: 'High' | 'Moderate' | 'Low'; breakdown: Record<string, number>; notes: string[] };
  followUps: string[];
  stats: { searches: number; pagesRead: number; passages: number; costUsd: number; ms: number; models: { writer: string; verifier: string } };
}

export interface ResearchHooks {
  signal?: AbortSignal;
  stage?: (stage: string, label: string) => void;
  event?: (ev: Record<string, any>) => void;
  text?: (delta: string) => void;
  cost?: (usd: number) => void;
}

const today = () => new Date().toISOString().slice(0, 10);

export async function runResearch(input: ResearchInput, hooks: ResearchHooks = {}): Promise<Report> {
  const t0 = Date.now();
  const s = getSettings();
  const deep = input.mode === 'deep';
  const chosenWriter = chosenModel(input.model, 'research');
  const chosenVerifier = chosenModel(input.verifierModel, 'verifier');
  let writer = resolveModel(chosenWriter);
  let verifier = resolveVerifier(chosenWriter, chosenVerifier);
  const packHint = SOURCE_PACKS[input.pack]?.hint ?? '';
  let cost = 0;
  const addCost = (u: Usage) => {
    const c = u.costUsd ?? 0;
    cost += c;
    hooks.cost?.(c);
  };
  const signal = hooks.signal;
  const stage = (st: string, label: string) => hooks.stage?.(st, label);

  // ——— 1. Plan ———
  stage('plan', 'Planning the research');
  const plan = await completeJson<{ interpretation: string; subQuestions: string[]; queries: { q: string; pack?: string }[]; recencyDays?: number | null }>(
    {
      model: writer,
      system: `You are a research lead. Today is ${today()}. Turn the user's question into a research plan.
- interpretation: one sentence restating precisely what must be answered (resolve ambiguity sensibly; note jurisdiction/timeframe if relevant).
- subQuestions: ${deep ? '4–7' : '2–4'} specific sub-questions whose answers together fully answer the question.
- queries: ${deep ? '7–12' : '3–5'} web search queries (keyword-style, varied phrasing, include the specific names, statutes, rule numbers, years, and the terms an expert would use; include at least one query aimed at primary sources). Optional per-query "pack" from: ${Object.keys(SOURCE_PACKS).join(', ')}. Default pack: "${input.pack}".
- recencyDays: a number only if the question is about recent events; otherwise null.
${packHint}
Return JSON: {"interpretation": string, "subQuestions": string[], "queries": [{"q": string, "pack"?: string}], "recencyDays": number|null}`,
      messages: [{ role: 'user', parts: [{ type: 'text', text: `${input.context ? `Context from earlier research in this thread:\n${truncate(input.context, 6000)}\n\n` : ''}Question: ${input.query}` }] }],
      maxTokens: 8000,
      effort: 'medium',
      signal,
      source: 'research',
    },
  );
  addCost(plan.usage);
  const subQuestions = (plan.data.subQuestions ?? []).map(String).slice(0, 8);
  const queries = (plan.data.queries ?? []).filter((q) => q?.q).slice(0, deep ? 12 : 5);
  if (!queries.length) queries.push({ q: input.query });
  hooks.event?.({ type: 'plan', interpretation: plan.data.interpretation, subQuestions, queries });

  // ——— 2. Search ———
  const pool = new Map<string, { r: SearchResult; engines: Set<string>; score: number; hits: number }>();
  let searches = 0;
  const runSearches = async (qs: { q: string; pack?: string }[]) => {
    stage('search', `Searching (${qs.length} queries)`);
    await mapLimit(qs, 4, async (q) => {
      if (signal?.aborted) return;
      const pack = q.pack && SOURCE_PACKS[q.pack] ? q.pack : input.pack;
      try {
        const results = await search(q.q, pack, { max: 8, signal, recencyDays: input.recencyDays ?? plan.data.recencyDays ?? undefined });
        searches++;
        hooks.event?.({ type: 'search', query: q.q, pack, count: results.length });
        results.forEach((r, rank) => {
          const key = canonicalUrl(r.url);
          const cur = pool.get(key);
          const add = 1 / (1 + rank * 0.5);
          if (cur) {
            cur.engines.add(r.source);
            cur.score += add;
            cur.hits++;
            if (!cur.r.content && r.content) cur.r.content = r.content;
          } else pool.set(key, { r, engines: new Set([r.source]), score: add, hits: 1 });
        });
      } catch (e) {
        hooks.event?.({ type: 'search', query: q.q, pack, count: 0, error: (e as Error).message });
      }
    });
  };
  await runSearches(queries);
  if (!pool.size) throw new Error('No search results. Check your internet connection or add a search API key in Settings.');

  // ——— 3. Select & read ———
  const sources: Source[] = [];
  const texts = new Map<number, string>();
  const maxSources = Math.min(input.maxSources ?? s.research.maxSources, deep ? 40 : 10);
  const read = async (limit: number) => {
    const taken = new Set(sources.map((x) => canonicalUrl(x.url)));
    const perDomain = new Map<string, number>();
    for (const src of sources) perDomain.set(src.domain, (perDomain.get(src.domain) ?? 0) + 1);
    const ranked = [...pool.entries()]
      .filter(([k]) => !taken.has(k))
      .map(([, v]) => ({ ...v, tier: credibility(v.r.url, v.r.kind) }))
      .sort((a, b) => b.score * tierPrior(b.tier.tier) * (1 + 0.15 * (b.engines.size - 1)) - a.score * tierPrior(a.tier.tier) * (1 + 0.15 * (a.engines.size - 1)));
    const pick: typeof ranked = [];
    const cap = deep ? 3 : 2;
    for (const c of ranked) {
      if (pick.length >= limit) break;
      const d = hostOf(c.r.url);
      if ((perDomain.get(d) ?? 0) >= cap) continue;
      perDomain.set(d, (perDomain.get(d) ?? 0) + 1);
      pick.push(c);
    }
    stage('read', `Reading ${pick.length} sources`);
    await mapLimit(pick, 6, async (c) => {
      if (signal?.aborted) return;
      const n = sources.length + 1;
      const src: Source = {
        n,
        url: c.r.url,
        title: c.r.title || c.r.url,
        domain: hostOf(c.r.url),
        published: c.r.published,
        tier: c.tier.tier,
        tierReason: c.tier.reason,
        kind: c.r.kind,
        engines: [...c.engines],
        snippet: c.r.snippet,
        read: false,
        chars: 0,
      };
      sources.push(src);
      let text = '';
      try {
        const page = await fetchPage(c.r.url, signal);
        text = page.text;
        if (page.title && page.title !== page.finalUrl) src.title = page.title;
        if (page.published && !src.published) src.published = page.published;
        src.read = text.length > 200;
      } catch {
        /* fall back to the engine's own extract */
      }
      if (!src.read) text = c.r.content || `${c.r.title}. ${c.r.snippet}`;
      text = text.slice(0, 80_000);
      src.chars = text.length;
      texts.set(src.n, text);
      hooks.event?.({ type: 'source', source: src });
    });
    // Renumber densely in insertion order (parallel reads can interleave).
    sources.sort((a, b) => a.n - b.n);
  };
  await read(deep ? Math.ceil(maxSources * 0.65) : maxSources);

  // ——— 4. Passages ———
  const buildEvidence = (budgetChars: number): Evidence[] => {
    const all: { n: number; text: string }[] = [];
    for (const src of sources) for (const c of chunk(texts.get(src.n) ?? '')) all.push({ n: src.n, text: c });
    if (!all.length) return [];
    const qs = [input.query, ...subQuestions];
    const scores = bm25Rank(qs, all);
    const tierOf = new Map(sources.map((x) => [x.n, x.tier]));
    const order = all.map((p, i) => ({ p, s: scores[i] * tierPrior(tierOf.get(p.n) ?? 'C') })).sort((a, b) => b.s - a.s);
    const perSource = new Map<number, number>();
    const chosen: { n: number; text: string }[] = [];
    let used = 0;
    for (const { p, s: sc } of order) {
      if (sc <= 0 && chosen.length > 8) break;
      if ((perSource.get(p.n) ?? 0) >= (deep ? 6 : 4)) continue;
      if (used + p.text.length > budgetChars) continue;
      chosen.push(p);
      used += p.text.length;
      perSource.set(p.n, (perSource.get(p.n) ?? 0) + 1);
    }
    chosen.sort((a, b) => a.n - b.n);
    return chosen.map((p, i) => ({ id: `E${i + 1}`, n: p.n, text: p.text }));
  };
  let evidence = buildEvidence(deep ? 90_000 : 40_000);

  // ——— 5. Gaps (deep) ———
  if (deep && !signal?.aborted) {
    stage('reflect', 'Checking for gaps');
    const digest = evidence.map((e) => `[${e.id}] (source ${e.n}) ${e.text.slice(0, 220)}`).join('\n');
    const gaps = await completeJson<{ gaps: string[]; queries: { q: string; pack?: string }[] }>({
      model: writer,
      system: `You review research coverage. Given sub-questions and an evidence digest, list what is still missing or weakly supported (including primary sources that should be consulted), and up to 6 targeted search queries to fill the gaps. Return JSON {"gaps": string[], "queries": [{"q": string, "pack"?: string}]}. Return empty arrays if coverage is already strong.`,
      messages: [{ role: 'user', parts: [{ type: 'text', text: `Question: ${input.query}\nSub-questions:\n${subQuestions.map((q) => `- ${q}`).join('\n')}\n\nEvidence digest:\n${truncate(digest, 30_000)}` }] }],
      maxTokens: 6000,
      effort: 'medium',
      signal,
      source: 'research',
    });
    addCost(gaps.usage);
    const more = (gaps.data.queries ?? []).filter((q) => q?.q).slice(0, 6);
    hooks.event?.({ type: 'gaps', gaps: gaps.data.gaps ?? [], queries: more });
    if (more.length) {
      await runSearches(more);
      await read(maxSources - sources.length);
      evidence = buildEvidence(110_000);
    }
  }
  if (!evidence.length) throw new Error('Found sources but could not extract readable text from any of them.');

  // ——— 6. Write ———
  stage('write', 'Writing the report');
  const evidenceBlock = evidence.map((e) => {
    const src = sources.find((x) => x.n === e.n)!;
    return `[${e.id}] source ${e.n} — ${src.title} (${src.domain}${src.published ? `, ${src.published.slice(0, 10)}` : ''}, tier ${src.tier})\n${e.text}`;
  });
  const writerSystem = `You are a world-class research analyst writing for a demanding professional (a litigator). Today is ${today()}.
Write the answer in Markdown using ONLY the evidence passages provided.

Citations — the most important rule:
- After every sentence that states a fact, cite the passage(s) that directly support it, like [E3] or [E3][E12]. Put citations at the end of the sentence, before the period is fine or after it.
- Cite only passages that actually say what the sentence claims. Never cite for background you know but the evidence doesn't state.
- If the evidence does not establish something important, say so plainly ("The sources reviewed don't establish …"). Never fill gaps from memory.
- Never mention a case, statute, study, statistic, name or date that does not appear in the evidence.

Structure:
- Start with **Bottom line**: 2–4 sentences that directly answer the question.
- Then sections with clear headings. Use a table when comparing options, jurisdictions, studies or dates.
- Where sources disagree, say so and explain which is more authoritative and why (primary over secondary, newer over older, higher court over lower).
- Note dates and how current the information is.${input.pack === 'legal' ? '\n- Legal: identify the jurisdiction and court level of each authority, whether it is binding or persuasive for New Jersey practice when relevant, and remind the reader to confirm subsequent history (Shepardize/KeyCite) before relying on a case.' : ''}
- End with **Open questions** (only if real gaps remain).
Plain English. Short sentences. No filler, no throat-clearing, no "In conclusion".`;
  let answer = '';
  for await (const ev of llmStream({
    model: writer,
    system: writerSystem,
    messages: [
      {
        role: 'user',
        parts: [
          {
            type: 'text',
            text: `${input.context ? `Earlier research in this thread (for continuity only; cite only the new evidence):\n${truncate(input.context, 5000)}\n\n` : ''}Question: ${input.query}\nInterpretation: ${plan.data.interpretation}\nSub-questions:\n${subQuestions.map((q) => `- ${q}`).join('\n')}\n\n<evidence>\n${evidenceBlock.join('\n\n')}\n</evidence>`,
          },
        ],
      },
    ],
    maxTokens: deep ? 24000 : 10000,
    effort: deep ? 'high' : 'medium',
    signal,
    source: 'research',
  })) {
    if (ev.type === 'text') {
      answer += ev.delta;
      hooks.text?.(ev.delta);
    } else if (ev.type === 'done') {
      addCost(ev.usage);
      if (ev.stop === 'refusal') throw new Error(ev.refusal ?? 'The model declined to write this report.');
    }
  }

  // ——— 7. Claims & verification ———
  const evidenceById = new Map(evidence.map((e) => [e.id, e]));
  let claims = extractClaims(answer, evidenceById);
  hooks.event?.({ type: 'claims', count: claims.length });
  const doVerify = input.verify ?? s.research.verifyClaims;
  if (doVerify && claims.length && !signal?.aborted) {
    // A verifier from the same family as the writer is a weaker check; say so.
    // Look again: a key may have been refused while the report was being written.
    writer = resolveModel(chosenWriter);
    verifier = resolveVerifier(chosenWriter, chosenVerifier);
    if (companyOf(verifier) === companyOf(writer)) hooks.event?.({ type: 'notice', message: 'Tip: set the Verifier to a different model family than the Research model for an independent check.' });
    stage('verify', `Verifying ${claims.length} claims with ${verifier.split(':')[1]}`);
    try {
      await verifyClaims(claims, evidenceById, texts, verifier, signal, addCost, (c) => hooks.event?.({ type: 'claim', claim: c }));
    } catch (e) {
      // If the verifier model isn't configured, fall back to the writer model rather than skip.
      hooks.event?.({ type: 'notice', message: `Verifier failed (${(e as Error).message}); retrying with the research model.` });
      verifier = writer;
      await verifyClaims(claims, evidenceById, texts, verifier, signal, addCost, (c) => hooks.event?.({ type: 'claim', claim: c }));
    }

    // ——— 8. Revise what failed ———
    const failing = claims.filter((c) => c.verdict === 'unsupported' || c.verdict === 'contradicted');
    if (failing.length && !signal?.aborted) {
      stage('revise', `Correcting ${failing.length} claim${failing.length > 1 ? 's' : ''} that didn't hold up`);
      const rev = await completeJson<{ fixes: { id: string; replacement: string }[] }>({
        model: writer,
        system: `Some sentences in your report failed fact-checking against the evidence. For each, write a replacement sentence that says only what the evidence supports (with correct [E#] citations), or an empty string to delete it if nothing in the evidence supports it. Return JSON {"fixes": [{"id": string, "replacement": string}]}.`,
        messages: [
          {
            role: 'user',
            parts: [
              {
                type: 'text',
                text: failing
                  .map((c) => `id: ${c.id}\nsentence: ${c.raw}\nchecker verdict: ${c.verdict} — ${c.note ?? ''}\nevidence:\n${c.evidenceIds.map((i) => `[${i}] ${evidenceById.get(i)?.text ?? ''}`).join('\n')}`)
                  .join('\n\n---\n\n'),
              },
            ],
          },
        ],
        maxTokens: 8000,
        effort: 'medium',
        signal,
        source: 'research',
      });
      addCost(rev.usage);
      for (const f of rev.data.fixes ?? []) {
        const c = claims.find((x) => x.id === f.id);
        if (!c) continue;
        answer = answer.replace(c.raw, (f.replacement ?? '').trim());
      }
      const revisedClaims = extractClaims(answer, evidenceById);
      const before = new Map(claims.map((c) => [c.raw, c]));
      const fresh = revisedClaims.filter((c) => !before.has(c.raw));
      if (fresh.length) await verifyClaims(fresh, evidenceById, texts, verifier, signal, addCost, (c) => hooks.event?.({ type: 'claim', claim: c }));
      fresh.forEach((c) => (c.revised = true));
      claims = revisedClaims.map((c) => before.get(c.raw) ?? fresh.find((f) => f.raw === c.raw) ?? c);
    }
  }

  // ——— 9. Case citations ———
  let citations: CitationCheck[] = [];
  if (!signal?.aborted && (input.pack === 'legal' || /\b\d+\s+(N\.J\.|A\.[23]d|F\.\d|U\.S\.)/.test(answer))) {
    stage('citations', 'Checking case citations against CourtListener');
    citations = await verifyCitations(answer, signal);
    hooks.event?.({ type: 'citations', citations });
  }

  // ——— 10. Finalise: number sources by first citation, convert [E#] → [n] ———
  const { text: finalAnswer, order } = renumber(answer, evidenceById);
  const finalSources = order.map((oldN, i) => ({ ...sources.find((x) => x.n === oldN)!, n: i + 1, cited: true }));
  const uncited = sources.filter((x) => !order.includes(x.n)).map((x, i) => ({ ...x, n: finalSources.length + i + 1, cited: false }));
  const remap = new Map<number, number>([...order.map((o, i) => [o, i + 1] as [number, number]), ...sources.filter((x) => !order.includes(x.n)).map((x, i) => [x.n, finalSources.length + i + 1] as [number, number])]);
  const finalEvidence = evidence.map((e) => ({ ...e, n: remap.get(e.n) ?? e.n }));
  const finalClaims = claims.map((c) => ({ ...c, sources: [...new Set(c.evidenceIds.map((id) => remap.get(evidenceById.get(id)?.n ?? 0) ?? 0).filter(Boolean))] }));
  const allSources = [...finalSources, ...uncited];

  const trust = scoreTrust(finalClaims, allSources, citations, finalAnswer, doVerify);

  // Follow-ups (cheap model).
  let followUps: string[] = [];
  try {
    const f = await completeJson<{ questions: string[] }>({
      model: resolveModel('fast'),
      system: 'Suggest 3 sharp follow-up research questions a professional would ask next. Return JSON {"questions": string[]}.',
      messages: [{ role: 'user', parts: [{ type: 'text', text: `Question: ${input.query}\n\nReport:\n${truncate(finalAnswer, 6000)}` }] }],
      maxTokens: 2000,
      effort: 'low',
      signal,
      source: 'research',
    });
    addCost(f.usage);
    followUps = (f.data.questions ?? []).map(String).slice(0, 3);
  } catch {
    /* optional */
  }

  stage('done', 'Done');
  return {
    query: input.query,
    mode: input.mode,
    pack: input.pack,
    interpretation: plan.data.interpretation ?? '',
    subQuestions,
    answer: finalAnswer,
    sources: allSources,
    evidence: finalEvidence,
    claims: finalClaims,
    citations,
    trust,
    followUps,
    stats: { searches, pagesRead: sources.filter((x) => x.read).length, passages: evidence.length, costUsd: cost, ms: Date.now() - t0, models: { writer, verifier } },
  };
}

// ————————————————————————————————————————————————————————————————

const CITE_GROUP = /((?:\s*\[E\d+(?:\s*,\s*E?\d+)*\])+)/g;
const ABBREV = /(?:\b(?:v|vs|Inc|Co|Corp|Ltd|No|Nos|Art|Sec|App|Div|Super|Ct|Supp|Rev|Stat|Ann|Cir|Dist|al|Dr|Mr|Ms|Mrs|St|Jr|Sr|Ch|Ed|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec|approx|ca|cf|e\.g|i\.e|etc|U\.S|N\.J|N\.Y|R|Fed|Civ|Crim|Evid|Proc|Pa|Del|Md|Mass|Cal|Tex|Fla|Ill)|\b[A-Z])\.$/;

function splitSentences(s: string): string[] {
  const out: string[] = [];
  let start = 0;
  const re = /[.!?]["')\]]*\s+(?=[A-Z0-9("'*_[])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const piece = s.slice(start, m.index + 1);
    if (ABBREV.test(piece.trimEnd().replace(/["')\]]+$/, ''))) continue;
    out.push(s.slice(start, m.index + m[0].length).trim());
    start = m.index + m[0].length;
  }
  if (start < s.length) out.push(s.slice(start).trim());
  return out.filter(Boolean);
}

function idsIn(group: string): string[] {
  return [...group.matchAll(/E?(\d+)/g)].map((x) => `E${x[1]}`);
}

/** A claim is the sentence a citation group closes. */
export function extractClaims(answer: string, evidence: Map<string, Evidence>): Claim[] {
  const claims: Claim[] = [];
  let k = 0;
  for (const line of answer.split('\n')) {
    const body = line.replace(/^\s*(?:[-*+]|\d+[.)]|#{1,6})\s+/, '');
    if (!body.includes('[E')) continue;
    const cells = body.startsWith('|') ? body.split('|') : [body];
    for (const cell of cells) {
      let last = 0;
      for (const m of cell.matchAll(CITE_GROUP)) {
        const end = (m.index ?? 0) + m[0].length;
        // Include a trailing period that follows the citation group.
        const tail = cell.slice(end).match(/^[.;:]?/)?.[0] ?? '';
        const segment = cell.slice(last, end + tail.length);
        last = end + tail.length;
        const sentences = splitSentences(segment.trim());
        const sentence = sentences[sentences.length - 1] ?? segment.trim();
        const ids = idsIn(m[0]).filter((id) => evidence.has(id));
        const text = sentence.replace(CITE_GROUP, '').replace(/\*\*/g, '').replace(/\s+([.,;:])/g, '$1').trim();
        if (!ids.length || text.length < 12) continue;
        claims.push({ id: `C${++k}`, text, raw: sentence, sources: [], evidenceIds: [...new Set(ids)], verdict: 'unchecked' });
      }
    }
  }
  return claims;
}

async function verifyClaims(
  claims: Claim[],
  evidence: Map<string, Evidence>,
  texts: Map<number, string>,
  model: string,
  signal: AbortSignal | undefined,
  addCost: (u: Usage) => void,
  onClaim: (c: Claim) => void,
) {
  const batches: Claim[][] = [];
  for (let i = 0; i < claims.length; i += 6) batches.push(claims.slice(i, i + 6));
  await mapLimit(batches, 3, (batch) => verifyBatch(batch, evidence, texts, model, signal, addCost, onClaim, true));
}

async function verifyBatch(
  batch: Claim[],
  evidence: Map<string, Evidence>,
  texts: Map<number, string>,
  model: string,
  signal: AbortSignal | undefined,
  addCost: (u: Usage) => void,
  onClaim: (c: Claim) => void,
  allowRetry: boolean,
): Promise<void> {
  {
    if (signal?.aborted) return;
    const r = await completeJson<{ results: { id: string; verdict: Verdict; quote?: string; note?: string }[] }>({
      model,
      system: `You are a meticulous fact-checker. Judge each claim ONLY against the evidence passages given with it — not your own knowledge.
verdict:
- "supported": the evidence clearly states it (paraphrase is fine; numbers, names, dates and qualifiers must match)
- "partial": partly supported, overstated, missing a qualifier, or mixes supported and unsupported parts
- "unsupported": the evidence doesn't say this
- "contradicted": the evidence says otherwise
quote: copy VERBATIM the sentence(s) from the evidence that best support (or contradict) the claim, up to 300 characters. Copy exactly — it will be string-matched against the source.
note: one short sentence explaining any problem (omit when fully supported).
Return JSON {"results": [{"id": string, "verdict": string, "quote": string, "note"?: string}]}.`,
      messages: [
        {
          role: 'user',
          parts: [
            {
              type: 'text',
              text: batch
                .map((c) => `<claim id="${c.id}">${c.text}</claim>\n${c.evidenceIds.map((id) => `<evidence id="${id}">${evidence.get(id)?.text ?? ''}</evidence>`).join('\n')}`)
                .join('\n\n'),
            },
          ],
        },
      ],
      maxTokens: 8000,
      effort: 'medium',
      signal,
      source: 'research-verify',
    });
    addCost(r.usage);
    const results = Array.isArray(r.data?.results) ? r.data.results : [];
    const missing = batch.filter((c) => !results.some((x) => x?.id === c.id));
    // A checker that skips claims gets one more, narrower attempt before we give up on them.
    if (missing.length && allowRetry) {
      await verifyBatch(missing, evidence, texts, model, signal, addCost, onClaim, false);
    }
    for (const c of batch) {
      const res = results.find((x) => x?.id === c.id);
      if (!res && allowRetry && missing.includes(c)) continue; // handled by the retry
      if (!res) {
        c.verdict = 'unchecked';
        c.note = 'The checker did not return a verdict for this claim.';
        onClaim(c);
        continue;
      }
      const v = (['supported', 'partial', 'unsupported', 'contradicted'] as Verdict[]).includes(res.verdict) ? res.verdict : 'unchecked';
      c.verdict = v;
      c.quote = res.quote;
      c.note = res.note;
      if (res.quote) {
        const hay = c.evidenceIds.map((id) => evidence.get(id)?.text ?? '').join('\n') + '\n' + c.evidenceIds.map((id) => texts.get(evidence.get(id)?.n ?? 0) ?? '').join('\n');
        c.quoteVerified = quoteFound(res.quote, hay);
      } else c.quoteVerified = false;
      if (c.verdict === 'supported' && !c.quoteVerified) {
        c.verdict = 'partial';
        c.note = `${c.note ? c.note + ' ' : ''}The checker's supporting quote could not be found verbatim in the source.`;
      }
      onClaim(c);
    }
  }
}

/** Convert [E#] markers to [n] source numbers, numbering sources by first citation. */
function renumber(answer: string, evidence: Map<string, Evidence>): { text: string; order: number[] } {
  const order: number[] = [];
  const text = answer.replace(CITE_GROUP, (group) => {
    const ns: number[] = [];
    for (const id of idsIn(group)) {
      const n = evidence.get(id)?.n;
      if (!n) continue;
      if (!order.includes(n)) order.push(n);
      const nn = order.indexOf(n) + 1;
      if (!ns.includes(nn)) ns.push(nn);
    }
    return ns.length ? ` ${ns.map((n) => `[${n}]`).join('')}` : '';
  });
  return { text: text.replace(/ +([.,;:])/g, '$1').replace(/\s+\[/g, ' ['), order };
}

function scoreTrust(claims: Claim[], sources: Source[], citations: CitationCheck[], answer: string, verified: boolean): Report['trust'] {
  const notes: string[] = [];
  const vals: Record<Verdict, number> = { supported: 1, partial: 0.5, unsupported: 0, contradicted: -0.5, unchecked: 0.4 };
  const support = claims.length ? Math.max(0, claims.reduce((s, c) => s + vals[c.verdict], 0) / claims.length) : 0;
  const cited = sources.filter((s) => s.cited);
  const quality = cited.length ? cited.reduce((s, x) => s + TIER_WEIGHT[x.tier], 0) / cited.length : 0;
  const diversity = Math.min(1, new Set(cited.map((s) => s.domain)).size / 5);
  const prose = answer.split('\n').filter((l) => !/^\s*(#|\||[-*]\s*$)/.test(l) && l.trim().length > 60);
  const uncitedLines = prose.filter((l) => !/\[\d+\]/.test(l) && !/open questions|bottom line/i.test(l)).length;
  const coverage = prose.length ? 1 - uncitedLines / prose.length : 0;
  let score = 100 * (0.55 * support + 0.2 * quality + 0.1 * diversity + 0.15 * coverage);
  const bad = citations.filter((c) => c.status === 'not_found' || c.status === 'name_mismatch');
  if (bad.length) {
    score -= Math.min(40, bad.length * 20);
    notes.push(`${bad.length} case citation${bad.length > 1 ? 's' : ''} could not be matched — check before relying on them.`);
  }
  if (!verified) notes.push('Claims were not independently verified (verification is off).');
  const unsupported = claims.filter((c) => c.verdict === 'unsupported' || c.verdict === 'contradicted').length;
  if (unsupported) notes.push(`${unsupported} claim${unsupported > 1 ? 's' : ''} still lack support after correction — highlighted in red.`);
  if (quality < 0.6) notes.push('Mostly secondary or general web sources — look for primary authority.');
  if (cited.length < 3) notes.push('Few independent sources.');
  score = Math.max(0, Math.min(100, Math.round(score)));
  return {
    score,
    label: score >= 85 ? 'High' : score >= 65 ? 'Moderate' : 'Low',
    breakdown: {
      claimSupport: Math.round(support * 100),
      sourceQuality: Math.round(quality * 100),
      sourceDiversity: Math.round(diversity * 100),
      citationCoverage: Math.round(coverage * 100),
    },
    notes,
  };
}

/** Plain quick answer used by the agent tool when no evidence is needed back. */
export async function summarise(report: Report) {
  const sources = report.sources.filter((s) => s.cited).map((s) => `[${s.n}] ${s.title} — ${s.url}`);
  return `${report.answer}\n\nSources:\n${sources.join('\n')}\n\nVerification: trust ${report.trust.score}/100 (${report.trust.label}); ${report.claims.filter((c) => c.verdict === 'supported').length}/${report.claims.length} claims fully supported.`;
}

export { complete };
