import type { Tool } from '../agent/loop.js';
import { runResearch, summarise } from './pipeline.js';
import { SOURCE_PACKS } from './search.js';

/** Lets any agent run a full verified research pass as one tool call. */
export function researchTool(): Tool {
  return {
    readOnly: true,
    def: {
      name: 'deep_research',
      description:
        'Run a complete research pass (multi-engine search, read sources, write a cited answer, independently verify every claim). Slower and costlier than web_search; use for questions that need a reliable, sourced answer.',
      schema: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          pack: { type: 'string', enum: Object.keys(SOURCE_PACKS) },
          depth: { type: 'string', enum: ['quick', 'deep'] },
        },
        required: ['question'],
      },
    },
    async run({ question, pack, depth }, ctx) {
      ctx.emit({ type: 'notice', message: `Researching: ${question}` });
      const report = await runResearch(
        { query: question, mode: depth === 'deep' ? 'deep' : 'quick', pack: pack ?? 'web' },
        {
          signal: ctx.signal,
          cost: (usd) => {
            ctx.budget.spentUsd += usd;
          },
        },
      );
      return { content: await summarise(report), display: { kind: 'research', trust: report.trust, sources: report.sources.filter((s) => s.cited).length } };
    },
  };
}
