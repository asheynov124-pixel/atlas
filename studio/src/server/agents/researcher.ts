import { newBudget, type Budget } from '../agent/loop.js';
import { addMemory, searchMemory } from '../agent/tools/memory.js';
import { complete, completeJson, resolveVerifier } from '../llm/index.js';
import { getSettings } from '../settings.js';
import type { RunHandle } from '../hub.js';
import { extractJson, mapLimit, truncate } from '../util.js';
import { executeAgent, pipeToRun } from './runner.js';
import { DEFAULT_RESEARCHER, logExperiment, saveAgent, getAgent, setVersionScore, type AgentConfig, type AgentRow } from './store.js';

/**
 * The recursive, self-improving researcher.
 *
 * A run is a research *program* of cycles. Each cycle:
 *   1. recall   — lessons and facts from earlier runs (long-term memory)
 *   2. propose  — hypotheses / sub-questions, refining the previous cycle's (a tree)
 *   3. investigate — one agent per hypothesis, with tools and (bounded) sub-agents, sharing a Budget
 *   4. evaluate — a *different* model scores the findings against an explicit rubric
 *   5. reflect  — writes lessons (what worked / failed and why) and sourced facts to memory
 *   6. improve  — proposes an edit to its own playbook; the edit is only adopted if it beats the
 *                 incumbent on the agent's Lab eval suite (guarded promotion — no silent drift)
 * Stops on: cycle limit, score plateau, budget, or cancel. Ends with a cited report.
 */

export interface Hypothesis {
  id: string;
  text: string;
  rationale?: string;
  approach?: 'search' | 'experiment' | 'analysis';
  parent?: string | null;
  cycle: number;
}

export interface Finding {
  hypothesisId: string;
  cycle: number;
  summary: string;
  verdict: 'supported' | 'refuted' | 'inconclusive';
  confidence: number;
  sources: { title?: string; url: string }[];
}

export function playbookSection(cfg: AgentConfig) {
  const pb = cfg.researcher?.playbook?.trim();
  return pb ? `## Your research playbook (you may improve this over time)\n${pb}` : '';
}

function spend(budget: Budget, handle: RunHandle | undefined, usd: number | null | undefined) {
  const v = usd ?? 0;
  budget.spentUsd += v;
  handle?.addCost(v);
}

/**
 * Evaluate incumbent vs candidate with the supplied evaluator and adopt the candidate only if it
 * wins by at least `minGain`. Every decision is logged as an experiment.
 */
export async function guardedPromotion(o: {
  agentId: string;
  incumbent: AgentConfig;
  candidate: AgentConfig;
  evaluate: (cfg: AgentConfig) => Promise<number>;
  minGain?: number;
  incumbentScore?: number;
  runId?: string;
  cycle?: number;
  rationale?: string;
}): Promise<{ promoted: boolean; candidateScore: number; incumbentScore: number; version?: number }> {
  const incumbentScore = o.incumbentScore ?? (await o.evaluate(o.incumbent));
  const candidateScore = await o.evaluate(o.candidate);
  const minGain = o.minGain ?? DEFAULT_RESEARCHER.minGain;
  const promoted = candidateScore > incumbentScore && candidateScore - incumbentScore >= minGain;
  let version: number | undefined;
  if (promoted) {
    const before = getAgent(o.agentId);
    if (before.config.researcher && o.incumbent.researcher) setVersionScore(o.agentId, before.version, incumbentScore);
    const r = saveAgent(o.agentId, {
      config: o.candidate,
      note: `Self-improvement (cycle ${o.cycle ?? '?'}): ${truncate(o.rationale ?? 'playbook update', 160, '…')}`,
      score: candidateScore,
    });
    version = r.agent.version;
  }
  logExperiment({
    agentId: o.agentId,
    runId: o.runId,
    cycle: o.cycle,
    kind: 'playbook',
    before: o.incumbent.researcher?.playbook,
    after: o.candidate.researcher?.playbook,
    rationale: o.rationale,
    candidateScore,
    incumbentScore,
    promoted,
    version: version ?? null,
    note: promoted ? `Promoted to v${version}` : `Rejected: needed ≥ ${(incumbentScore + minGain).toFixed(3)}, got ${candidateScore.toFixed(3)}`,
  });
  return { promoted, candidateScore, incumbentScore, version };
}

export interface ProgramResult {
  report: string;
  bestScore: number;
  cycles: number;
  stop: 'cycles' | 'plateau' | 'budget' | 'cancelled';
  findings: Finding[];
}

export async function runResearchProgram(o: { agent: AgentRow; config: AgentConfig; question: string; handle: RunHandle; model?: string }): Promise<ProgramResult> {
  const { agent, handle } = o;
  let config = o.config;
  const rc = { ...DEFAULT_RESEARCHER, ...(config.researcher ?? {}) };
  const question = o.question.trim() || rc.goal || 'Pick the most valuable open question in your area and investigate it.';
  const settings = getSettings();
  const mainModel = o.model ?? config.model;
  const verifier = settings.models.verifier || mainModel;
  const budget = newBudget(config.budgetUsd, Math.max(config.maxSteps, 10) * (rc.hypothesesPerCycle * rc.cycles + 4));
  const signal = handle.signal;
  const emit = handle.emit;

  const hypotheses: Hypothesis[] = [];
  const findings: Finding[] = [];
  const scores: number[] = [];
  let best = -1;
  let sinceBest = 0;
  let incumbentSuiteScore: number | undefined;
  let stop: ProgramResult['stop'] = 'cycles';
  let lastEval: { score: number; reason: string; gaps: string[] } | null = null;

  emit({ type: 'program_start', question, cycles: rc.cycles, hypothesesPerCycle: rc.hypothesesPerCycle, metric: rc.metric, verifier, version: agent.version });

  const outOfBudget = () => budget.maxUsd > 0 && budget.spentUsd >= budget.maxUsd;

  for (let cycle = 1; cycle <= rc.cycles; cycle++) {
    if (signal.aborted) {
      stop = 'cancelled';
      break;
    }
    if (outOfBudget()) {
      stop = 'budget';
      break;
    }
    emit({ type: 'cycle_start', cycle });

    // 1. recall
    const lessons = searchMemory(agent.id, question, 6, 'lesson');
    const facts = searchMemory(agent.id, question, 8, 'fact');
    emit({ type: 'recall', cycle, lessons: lessons.map((l) => l.content), facts: facts.map((f) => f.content) });

    // 2. propose
    const prior = findings.map((f) => `- [${f.hypothesisId}] ${f.verdict} (${Math.round(f.confidence * 100)}%): ${truncate(f.summary, 300, '…')}`).join('\n');
    let proposed: Hypothesis[] = [];
    try {
      const { data, usage } = await completeJson<{ hypotheses: any[] }>({
        model: mainModel,
        system: `${config.system}\n\n${playbookSection(config)}\n\nYou are planning cycle ${cycle} of a research program.`,
        messages: [
          {
            role: 'user',
            parts: [
              {
                type: 'text',
                text: [
                  `RESEARCH QUESTION:\n${question}`,
                  lessons.length ? `LESSONS FROM PAST RUNS:\n${lessons.map((l) => `- ${l.content}`).join('\n')}` : '',
                  facts.length ? `KNOWN FACTS (from memory):\n${facts.map((f) => `- ${f.content}`).join('\n')}` : '',
                  prior ? `FINDINGS SO FAR:\n${prior}` : '',
                  lastEval ? `LAST EVALUATION (score ${lastEval.score.toFixed(2)}): ${lastEval.reason}\nGAPS: ${lastEval.gaps.join('; ')}` : '',
                  `Propose exactly ${rc.hypothesesPerCycle} hypotheses or sub-questions that would most improve the answer now. Each must be independently investigable. Refine or challenge earlier ones where useful (set "parent" to the earlier id). Use "experiment" when a claim can be tested with code or data.`,
                  'Return JSON: {"hypotheses":[{"text": string, "rationale": string, "approach": "search"|"experiment"|"analysis", "parent": string|null}]}',
                ]
                  .filter(Boolean)
                  .join('\n\n'),
              },
            ],
          },
        ],
        maxTokens: 6000,
        signal,
        source: `agent:${agent.id}:plan`,
      });
      spend(budget, handle, usage.costUsd);
      proposed = (data?.hypotheses ?? []).slice(0, rc.hypothesesPerCycle).map((h: any, i: number) => ({
        id: `H${cycle}.${i + 1}`,
        text: String(h.text ?? h.question ?? '').trim(),
        rationale: h.rationale ? String(h.rationale) : undefined,
        approach: ['search', 'experiment', 'analysis'].includes(h.approach) ? h.approach : 'search',
        parent: h.parent && hypotheses.some((x) => x.id === h.parent) ? h.parent : null,
        cycle,
      }));
    } catch (e) {
      if (signal.aborted) {
        stop = 'cancelled';
        break;
      }
      emit({ type: 'notice', message: `Planning failed: ${(e as Error).message}` });
    }
    proposed = proposed.filter((h) => h.text);
    if (!proposed.length) proposed = [{ id: `H${cycle}.1`, text: question, approach: 'search', parent: null, cycle }];
    hypotheses.push(...proposed);
    emit({ type: 'hypotheses', cycle, items: proposed });

    // 3. investigate (bounded concurrency; sub-agents share the same budget)
    const cycleFindings = await mapLimit(proposed, 2, async (h): Promise<Finding | null> => {
      if (signal.aborted || outOfBudget()) return null;
      const channel = `h-${h.id}`;
      emit({ type: 'investigate_start', cycle, hypothesisId: h.id, channel });
      try {
        const r = await executeAgent({
          agentId: agent.id,
          config,
          input: `Investigate this ${h.approach === 'experiment' ? 'hypothesis by designing and running a small experiment (use code tools)' : 'question'} in service of the research question.\n\nRESEARCH QUESTION: ${question}\n${h.approach === 'experiment' ? 'HYPOTHESIS' : 'SUB-QUESTION'}: ${h.text}\n${h.rationale ? `WHY IT MATTERS: ${h.rationale}\n` : ''}\nWork efficiently. Cite sources for every claim. End your reply with a JSON block:\n{"summary": "what you found, 2-6 sentences", "verdict": "supported"|"refuted"|"inconclusive", "confidence": 0..1, "sources": [{"title": string, "url": string}]}`,
          appendSystem: playbookSection(config),
          signal,
          budget,
          model: mainModel,
          onEvent: pipeToRun(handle),
          channel,
          noMemoryWrite: true,
          source: `agent:${agent.id}:investigate`,
        });
        let parsed: any = {};
        try {
          parsed = extractJson(r.output);
        } catch {
          parsed = { summary: truncate(r.output, 800, '…') };
        }
        const f: Finding = {
          hypothesisId: h.id,
          cycle,
          summary: String(parsed.summary ?? '').trim() || truncate(r.output, 600, '…'),
          verdict: ['supported', 'refuted', 'inconclusive'].includes(parsed.verdict) ? parsed.verdict : 'inconclusive',
          confidence: Math.max(0, Math.min(1, Number(parsed.confidence) || 0.5)),
          sources: Array.isArray(parsed.sources) ? parsed.sources.filter((s: any) => s?.url).slice(0, 12).map((s: any) => ({ title: s.title ? String(s.title) : undefined, url: String(s.url) })) : [],
        };
        emit({ type: 'finding', ...f });
        return f;
      } catch (e) {
        emit({ type: 'notice', message: `Investigation ${h.id} failed: ${(e as Error).message}` });
        return null;
      }
    });
    findings.push(...cycleFindings.filter((f): f is Finding => !!f));
    if (signal.aborted) {
      stop = 'cancelled';
      break;
    }

    // 4. evaluate with an independent model
    let score = 0;
    try {
      const { data, usage } = await completeJson<{ score: number; reason: string; gaps: string[] }>({
        model: resolveVerifier(mainModel, verifier),
        system: 'You are an exacting research reviewer. Score the current state of the research against the rubric. Be skeptical of findings without sources. Reply as JSON.',
        messages: [
          {
            role: 'user',
            parts: [
              {
                type: 'text',
                text: `QUESTION:\n${question}\n\nRUBRIC:\n${rc.metric}\n\nFINDINGS:\n${findings.map((f) => `- [${f.hypothesisId}] ${f.verdict}, confidence ${f.confidence}: ${f.summary}\n  sources: ${f.sources.map((s) => s.url).join(', ') || 'none'}`).join('\n')}\n\nReturn JSON: {"score": 0..1, "reason": string, "gaps": [string]}`,
              },
            ],
          },
        ],
        maxTokens: 4000,
        effort: 'low',
        signal,
        source: `agent:${agent.id}:evaluate`,
      });
      spend(budget, handle, usage.costUsd);
      score = Math.max(0, Math.min(1, Number(data?.score) || 0));
      lastEval = { score, reason: String(data?.reason ?? ''), gaps: Array.isArray(data?.gaps) ? data.gaps.map(String).slice(0, 8) : [] };
    } catch (e) {
      lastEval = { score: 0, reason: `Evaluation failed: ${(e as Error).message}`, gaps: [] };
    }
    scores.push(score);
    emit({ type: 'evaluation', cycle, score, reason: lastEval.reason, gaps: lastEval.gaps, verifier });
    if (score > best + 1e-9) {
      best = score;
      sinceBest = 0;
    } else sinceBest++;

    // 5. reflect → long-term memory
    try {
      const { data, usage } = await completeJson<{ lessons: { content: string; tags?: string }[]; facts: { content: string; source?: string }[] }>({
        model: mainModel,
        system: 'You reflect on your own research process to get better next time. Be concrete and specific; generic advice is worthless.',
        messages: [
          {
            role: 'user',
            parts: [
              {
                type: 'text',
                text: `QUESTION: ${question}\nCYCLE ${cycle} SCORE: ${score.toFixed(2)} — ${lastEval.reason}\nGAPS: ${lastEval.gaps.join('; ')}\n\nTHIS CYCLE:\n${proposed.map((h) => {
                  const f = findings.find((x) => x.hypothesisId === h.id);
                  return `- ${h.id} (${h.approach}) "${h.text}" → ${f ? `${f.verdict}, ${f.sources.length} sources: ${truncate(f.summary, 240, '…')}` : 'no result'}`;
                }).join('\n')}\n\nReturn JSON: {"lessons": [{"content": "process lesson: what worked or failed and why, phrased as advice", "tags": "comma,separated"}], "facts": [{"content": "a verified, self-contained fact", "source": "url"}]}. At most 3 lessons and 6 facts. Only include facts that have a source.`,
              },
            ],
          },
        ],
        maxTokens: 4000,
        signal,
        source: `agent:${agent.id}:reflect`,
      });
      spend(budget, handle, usage.costUsd);
      const ls = (data?.lessons ?? []).filter((l) => l?.content).slice(0, 3);
      const fs = (data?.facts ?? []).filter((f) => f?.content && f?.source).slice(0, 6);
      for (const l of ls) addMemory(agent.id, 'lesson', String(l.content), String(l.tags ?? ''), 1.2);
      for (const f of fs) addMemory(agent.id, 'fact', `${f.content} (source: ${f.source})`, 'research');
      emit({ type: 'lessons', cycle, lessons: ls.map((l) => l.content), facts: fs.map((f) => `${f.content} (${f.source})`) });
    } catch (e) {
      if (!signal.aborted) emit({ type: 'notice', message: `Reflection failed: ${(e as Error).message}` });
    }

    // 6. self-improvement with guarded promotion
    if (rc.selfImprove && !signal.aborted && !outOfBudget()) {
      try {
        const { data, usage } = await completeJson<{ playbook: string; rationale: string }>({
          model: mainModel,
          system: 'You improve your own research playbook. Keep it short (≤ 12 numbered rules), concrete and general enough to help on future questions — not specific to this one.',
          messages: [
            {
              role: 'user',
              parts: [
                {
                  type: 'text',
                  text: `CURRENT PLAYBOOK:\n${rc.playbook}\n\nEVIDENCE FROM THIS CYCLE:\nscore ${score.toFixed(2)}; reviewer: ${lastEval.reason}; gaps: ${lastEval.gaps.join('; ')}\nLessons: ${searchMemory(agent.id, question, 5, 'lesson').map((l) => l.content).join(' | ')}\n\nPropose a revised playbook that would have scored higher. Return JSON: {"playbook": string, "rationale": string}. If no change is warranted, return the same playbook.`,
                },
              ],
            },
          ],
          maxTokens: 3000,
          signal,
          source: `agent:${agent.id}:improve`,
        });
        spend(budget, handle, usage.costUsd);
        const nextPb = String(data?.playbook ?? '').trim();
        if (nextPb && nextPb !== rc.playbook.trim()) {
          emit({ type: 'proposal', cycle, before: rc.playbook, after: nextPb, rationale: data?.rationale ?? '' });
          const candidate: AgentConfig = { ...config, researcher: { ...rc, playbook: nextPb } };
          if (!rc.evalSuiteId) {
            logExperiment({ agentId: agent.id, runId: handle.id, cycle, kind: 'playbook', before: rc.playbook, after: nextPb, rationale: data?.rationale, promoted: false, note: 'No eval suite linked — proposal recorded, not applied.' });
            emit({ type: 'promotion', cycle, promoted: false, note: 'No eval suite linked — link one in the agent’s Researcher settings to enable guarded self-improvement.' });
          } else {
            const { scoreConfig } = await import('../lab/suites.js');
            const evaluate = async (cfg: AgentConfig) => {
              const r = await scoreConfig(rc.evalSuiteId!, agent.id, cfg, { signal, maxCases: rc.promotionCases, appendSystem: playbookSection(cfg), label: 'promotion' });
              spend(budget, handle, r.cost);
              return r.score;
            };
            const res = await guardedPromotion({ agentId: agent.id, incumbent: config, candidate, evaluate, minGain: rc.minGain, incumbentScore: incumbentSuiteScore, runId: handle.id, cycle, rationale: data?.rationale });
            emit({ type: 'promotion', cycle, ...res });
            if (res.promoted) {
              config = candidate;
              Object.assign(rc, candidate.researcher);
              incumbentSuiteScore = res.candidateScore;
            } else incumbentSuiteScore = res.incumbentScore;
          }
        }
      } catch (e) {
        if (!signal.aborted) emit({ type: 'notice', message: `Self-improvement step failed: ${(e as Error).message}` });
      }
    }

    if (sinceBest >= rc.plateau && cycle < rc.cycles) {
      stop = 'plateau';
      emit({ type: 'notice', message: `Stopping early: no improvement for ${rc.plateau} cycle(s).` });
      break;
    }
  }

  // Final report
  let report = '';
  if (!signal.aborted && findings.length) {
    try {
      const sources: string[] = [];
      for (const f of findings) for (const s of f.sources) if (!sources.includes(s.url)) sources.push(s.url);
      const r = await complete(
        {
          model: mainModel,
          system: 'Write a clear, well-structured research report in Markdown. Lead with the answer. Cite sources inline as [n] using the numbered source list provided, and only those. State uncertainty and open questions honestly.',
          messages: [
            {
              role: 'user',
              parts: [
                {
                  type: 'text',
                  text: `QUESTION: ${question}\n\nFINDINGS:\n${findings.map((f) => `- (${f.verdict}, ${Math.round(f.confidence * 100)}%) ${f.summary} [sources: ${f.sources.map((s) => sources.indexOf(s.url) + 1).join(', ')}]`).join('\n')}\n\nSOURCES:\n${sources.map((u, i) => `[${i + 1}] ${u}`).join('\n')}\n\nEnd with a "Sources" section listing them.`,
                },
              ],
            },
          ],
          maxTokens: 12000,
          signal,
          source: `agent:${agent.id}:report`,
        },
        (ev) => {
          if (ev.type === 'text') handle.text(ev.delta);
        },
      );
      spend(budget, handle, r.usage.costUsd);
      report = r.text;
    } catch (e) {
      report = findings.map((f) => `- **${f.hypothesisId}** (${f.verdict}): ${f.summary}`).join('\n');
      emit({ type: 'notice', message: `Report writing failed: ${(e as Error).message}` });
    }
  } else if (signal.aborted) stop = 'cancelled';

  emit({ type: 'program_end', stop, bestScore: Math.max(0, best), scores, findings: findings.length, spentUsd: budget.spentUsd });
  return { report, bestScore: Math.max(0, best), cycles: scores.length, stop, findings };
}
