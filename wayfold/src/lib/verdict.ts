// What a check on a kept question can conclude, and how the server reads it from Claude's reply.
// No imports, so `npm test` can run it on its own.

export type Verdict = "changed" | "minor" | "none";

/**
 * Claude ends its searching with a line like "VERDICT: CHANGED", then the write-up.
 * Anything before that line is it talking to itself between searches. Returns null when there is
 * no usable verdict, so an unclear reply is never shown as "nothing changed".
 */
export function parseVerdict(text: string): { verdict: Verdict; body: string } | null {
  const lines = [...text.matchAll(/^[ \t]*\**VERDICT:\**[ \t]*\**(CHANGED|MINOR|NONE)\b[^\n]*$/gim)];
  const last = lines[lines.length - 1];
  if (!last) return null;
  const verdict = last[1].toLowerCase() as Verdict;
  const body = text.slice(last.index + last[0].length).trim();
  if (verdict !== "none" && !body) return null;
  return { verdict, body };
}
