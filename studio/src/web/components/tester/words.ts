import type { AppTest, TestReport } from '../../../server/tester/types';

/** What the builder is asked to fix. Only what was ticked, with the steps that lead to each one. */
export function fixRequest(r: TestReport, chosen: Set<string>): string {
  const lines = r.problems
    .filter((p) => chosen.has(p.text))
    .map((p) => {
      const step = r.steps.find((s) => s.n === p.step);
      return `- ${p.text}${step ? ` (Step ${step.n}: ${step.did})` : ''}`;
    });
  return `A tester opened this app on a phone-size screen (390 by 844), pressed its buttons and found these problems. Find the cause of each one in the code and fix it. Don't change anything else, and don't hide a problem by removing the button.\n\n${lines.join('\n')}`;
}

/** Everything serious is ticked to begin with. If nothing is, all of it is. */
export function firstChoice(r: TestReport): Set<string> {
  const serious = r.problems.filter((p) => p.serious);
  return new Set((serious.length ? serious : r.problems).map((p) => p.text));
}

export const badge = (t: AppTest): { label: string; tone: 'good' | 'bad' | 'warn' | 'default' } =>
  t.status === 'working' ? { label: 'Testing', tone: 'default' }
  : t.status === 'stopped' ? { label: 'Stopped', tone: 'default' }
  : t.status === 'failed' ? { label: 'Couldn’t test', tone: 'warn' }
  : t.report?.problems.some((p) => p.serious) ? { label: 'Something is broken', tone: 'bad' }
  : t.report?.problems.length ? { label: 'Works, with things to look at', tone: 'warn' }
  : { label: 'Nothing broke', tone: 'good' };
