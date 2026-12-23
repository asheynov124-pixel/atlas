export type Forum = "nj-state" | "dnj";

/** One paragraph of a Word document. `num` is its list number when Word auto-numbers it or it starts "12." */
export interface Para { index: number; text: string; num?: string }

export interface RecordPage { n: number; text: string; lines?: Record<number, string> }

export interface RecordDoc {
  label: string;            // "A" for Ex. A
  title: string;            // "Rivera Dep"
  aliases: string[];        // short names a brief may use instead of the exhibit letter
  file: string;
  kind: "transcript" | "document";
  pages: RecordPage[];
  unread?: { pages: number[]; why?: string }; // scanned pages no words could be read from (counted from the first page of the PDF)
}

export type Locator =
  | { kind: "pageline"; p1: number; l1: number; p2: number; l2: number }
  | { kind: "page"; p1: number; p2: number }
  | { kind: "para"; n1: number; n2: number }
  | { kind: "whole" };

export interface RecordCite { raw: string; start: number; end: number; label?: string; alias?: string; loc: Locator }

export type Severity = "error" | "warn" | "info";

export interface Finding {
  para: number;             // paragraph index in the document
  num?: string;             // numbered-fact number, if any
  severity: Severity;
  code: string;
  message: string;
  cite?: string;
  passage?: string;         // what the record actually says at the cited spot
}
