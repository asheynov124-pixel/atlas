import type { Source } from "./kept";
import type { Did } from "./work";

// The pages an answer rests on: finding them in its words, whichever way their addresses are written there.

const plain = (u: string) =>
  u
    .replace(/^https?:\/\/(www\.)?/i, "")
    .replace(/#.*$/, "")
    .replace(/%(28|29|5b|5d)/gi, decodeURIComponent)
    .replace(/\/$/, "")
    .toLowerCase();

/** Whether two addresses are the same page, however they were copied. */
export const samePage = (a: string, b: string) => a === b || plain(a) === plain(b);

/** The page's address as it was found, or undefined when it never was. */
export function pageFor(address: string, found: Iterable<string>): string | undefined {
  const all = [...found];
  return all.includes(address) ? address : all.find((u) => samePage(u, address));
}

/** The pages a text links to, in the order it does, of those that were found. */
export function linkedPages<P>(text: string, found: ReadonlyMap<string, P>): Map<string, P> {
  const linked = new Map<string, P>();
  if (!found.size) return linked;
  for (const [address] of text.matchAll(/https?:\/\/(?:[^\s()<>"[\]]|\([^\s()]*\)|\[[^\s[\]]*\])+/g)) {
    const url = pageFor(address, found.keys()) ?? pageFor(address.replace(/[.,;:!?*_|]+$/, ""), found.keys());
    if (url) linked.set(url, found.get(url)!);
  }
  return linked;
}

/** Whether it can be said that an answer rests on these pages, and not only that they were found. */
export const restsOn = (text: string, sources: Source[]) => sources.some((s) => s.quote) || linkedPages(text, new Map(sources.map((s) => [s.url, s]))).size > 0;

/** The pages behind the numbers in an answer that never finished, so never got its list. */
export function numberedPages(text: string, did: Did[]): Source[] {
  const read = new Map(did.flatMap((d) => (d.k === "search" ? d.pages : [])).map((p) => [p.url, p]));
  const out: Source[] = [];
  for (const [, n, address] of text.matchAll(/ \[(\d{1,2})\]\((https?:\/\/[^()\s]+)\)/g)) {
    if (Number(n) !== out.length + 1) continue; // seen before
    const url = pageFor(address, read.keys());
    out.push(url ? read.get(url)! : { url: address, title: "" });
  }
  return out;
}
