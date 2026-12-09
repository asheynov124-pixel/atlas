// Shapes shared by the server and the web app.

/** One transcript line. Times are seconds from the start of the recording. */
export interface Segment {
  s: number;
  e: number;
  t: string;
  /** Speaker id, e.g. "A". Absent when the engine does not label speakers. */
  spk?: string;
}

export interface Bookmark {
  at: number;
  label?: string;
}

export type NoteKind = 'recording' | 'import' | 'text';
export type NoteStatus = 'recording' | 'processing' | 'ready' | 'error';
export type Stage = 'download' | 'prepare' | 'transcribe' | 'title' | 'document' | 'done';

export interface NoteSummary {
  id: string;
  title: string;
  kind: NoteKind;
  status: NoteStatus;
  stage: Stage | null;
  error: string | null;
  folderId: string | null;
  starred: boolean;
  durationSec: number;
  createdAt: string;
  updatedAt: string;
  trashedAt: string | null;
  preview: string;
  docCount: number;
}

export interface Note extends NoteSummary {
  segments: Segment[];
  /** Speaker id to display name, e.g. { A: "Judge Lee" }. */
  speakers: Record<string, string>;
  bookmarks: Bookmark[];
  context: string;
  engine: string | null;
  language: string | null;
  hasAudio: boolean;
  /** Kept out of automatic audio deletion, e.g. for a litigation hold. */
  audioHold: boolean;
  /** When the audio was deleted, by hand or by the retention rule. */
  audioRemovedAt: string | null;
  srcParts: number;
  docs: Doc[];
}

export type DocStatus = 'writing' | 'ready' | 'error';

export interface DocOptions {
  citations?: boolean;
  length?: Length;
  language?: string;
  instructions?: string;
  /** Set on a translation: the document it translates. */
  translateOf?: string;
}

export interface Doc {
  id: string;
  noteId: string;
  templateId: string;
  title: string;
  body: string;
  status: DocStatus;
  model: string | null;
  error: string | null;
  options: DocOptions;
  createdAt: string;
  updatedAt: string;
}

export type Length = 'brief' | 'standard' | 'detailed';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface Folder {
  id: string;
  name: string;
  count: number;
}

export interface Settings {
  stt: { provider: string; model: string; language: string };
  llm: { provider: string; model: string };
  autoTemplate: string;
  autoTitle: boolean;
  citations: boolean;
  length: Length;
  docLanguage: string;
  aboutMe: string;
  customBaseUrl: string;
  /** Delete the audio of finished recordings older than this many days. 0 keeps it forever. */
  audioRetentionDays: number;
}

/** Audio storage now, and what a retention rule of `days` would delete. */
export interface RetentionReport {
  days: number;
  total: { count: number; bytes: number };
  held: { count: number; bytes: number };
  wouldDelete: { count: number; bytes: number };
}

export interface KeyState {
  set: boolean;
  source: 'saved' | 'env' | 'platform' | null;
  hint: string;
}

export interface Health {
  database: boolean;
  ffmpeg: boolean;
  cloud: boolean;
  version: string;
  sealedWithEnvSecret: boolean;
}

export interface Recommendation {
  id: string;
  why: string;
}
