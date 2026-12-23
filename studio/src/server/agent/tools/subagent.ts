import type { Tool } from '../loop.js';
import { runAgent } from '../loop.js';

/**
 * Lets an agent delegate a focused sub-task to a fresh copy of itself (optionally on a
 * different model). Sub-agents share the parent's Budget, so recursion is bounded by
 * dollars and steps, and by `maxDepth`.
 */
export function subagentTool(opts: {
  maxDepth: number;
  system: string;
  getTools: (depth: number) => Tool[];
}): Tool {
  let n = 0;
  return {
    def: {
      name: 'spawn_subagent',
      description:
        'Delegate a self-contained sub-task to a sub-agent that works independently and returns a written result. Give it everything it needs in `task` — it cannot see this conversation. Use for parallelisable research or exploration.',
      schema: {
        type: 'object',
        properties: {
          task: { type: 'string' },
          model: { type: 'string', description: 'Optional "provider:model" for the sub-agent' },
        },
        required: ['task'],
      },
    },
    async run({ task, model }, ctx) {
      if (ctx.depth + 1 > opts.maxDepth) return { content: `Max recursion depth (${opts.maxDepth}) reached — do this yourself.`, isError: true };
      const channel = `sub-${ctx.depth + 1}-${++n}`;
      ctx.emit({ type: 'subagent', phase: 'start', channel, task });
      const r = await runAgent({
        model: model ?? ctx.model,
        system: `${opts.system}\n\nYou are a sub-agent (depth ${ctx.depth + 1}). Complete the task and finish with a concise, self-contained report of your findings, with sources.`,
        messages: [{ role: 'user', parts: [{ type: 'text', text: task }] }],
        tools: opts.getTools(ctx.depth + 1),
        budget: ctx.budget,
        signal: ctx.signal,
        onEvent: ctx.emit,
        depth: ctx.depth + 1,
        env: ctx.env,
        channel,
        source: 'subagent',
      });
      ctx.emit({ type: 'subagent', phase: 'end', channel, task, result: r.text.slice(0, 2000) });
      return r.text || `(sub-agent ended: ${r.stop}${r.error ? ` — ${r.error}` : ''})`;
    },
  };
}
