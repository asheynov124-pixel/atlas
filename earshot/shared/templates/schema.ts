// A template is a brief for one kind of document: who writes it, what the
// reader needs from it, and the sections in order. The system prompt in
// shared/prompts.ts carries the rules every document follows, so templates
// only say what is particular to them.

export type SectionFormat = 'prose' | 'bullets' | 'numbered' | 'table' | 'keyvalue' | 'checklist' | 'quotes' | 'timeline';

export interface Section {
  title: string;
  format: SectionFormat;
  instruction: string;
}

export type CategoryId =
  | 'everyday'
  | 'legal'
  | 'meetings'
  | 'sales'
  | 'people'
  | 'business'
  | 'medical'
  | 'education'
  | 'research'
  | 'media'
  | 'builders'
  | 'creative'
  | 'faith'
  | 'personal';

export interface Template {
  id: string;
  name: string;
  emoji: string;
  category: CategoryId;
  /** One line on the card. */
  tagline: string;
  /** The recording this fits; also used to pick a template automatically. */
  whenToUse: string;
  /** Who is writing, and what they notice that others miss. */
  role: string;
  /** What the reader can do once they have the document. */
  goal: string;
  sections: Section[];
  /** Extra rules for this document only. */
  rules?: string[];
  /** False for documents that never carry timestamps, like letters. */
  citations?: boolean;
  /** False for documents with no headings, like a letter or an email. */
  headings?: boolean;
  custom?: boolean;
}

export interface Category {
  id: CategoryId;
  name: string;
  emoji: string;
  description: string;
}

export const CATEGORIES: Category[] = [
  { id: 'everyday', name: 'Everyday', emoji: '✨', description: 'Fast, general-purpose documents for any recording.' },
  { id: 'legal', name: 'Legal', emoji: '⚖️', description: 'Consultations, depositions, hearings, mediations, interviews and dictation.' },
  { id: 'meetings', name: 'Meetings & Teams', emoji: '🤝', description: 'Minutes, decisions, one-on-ones, standups and planning.' },
  { id: 'sales', name: 'Sales & Customers', emoji: '📈', description: 'Discovery, qualification, follow-ups and customer calls.' },
  { id: 'people', name: 'Hiring & People', emoji: '🧑‍💼', description: 'Interviews, scorecards, references and reviews.' },
  { id: 'business', name: 'Business & Strategy', emoji: '💼', description: 'Board meetings, negotiations, pitches and strategy sessions.' },
  { id: 'medical', name: 'Health & Clinical', emoji: '🩺', description: 'Clinical notes for professionals and plain-language visit recaps.' },
  { id: 'education', name: 'Study & Teaching', emoji: '🎓', description: 'Lecture notes, study guides and practice questions.' },
  { id: 'research', name: 'Research & Interviews', emoji: '🔬', description: 'User research, journalism and oral history.' },
  { id: 'media', name: 'Video, Podcast & Creators', emoji: '🎬', description: 'Show notes, chapters, clips and repurposed posts.' },
  { id: 'builders', name: 'Builders & AI', emoji: '🛠️', description: 'Turn talk into specs, bug reports and paste-ready prompts.' },
  { id: 'creative', name: 'Writing & Creative', emoji: '✍️', description: 'Turn spoken drafts and ideas into prose.' },
  { id: 'faith', name: 'Faith & Community', emoji: '🕊️', description: 'Sermons, study groups and community meetings.' },
  { id: 'personal', name: 'Personal & Life', emoji: '🌱', description: 'Journals, family conversations, appointments and to-dos.' },
];

export const FORMAT_GUIDE: Record<SectionFormat, string> = {
  prose: 'short paragraphs',
  bullets: 'a "- " bulleted list',
  numbered: 'a "1." numbered list',
  table: 'a Markdown table with a header row',
  keyvalue: '"- **Label:** value" lines',
  checklist: '"- [ ] " checklist items',
  quotes: '"> " blockquotes, each an exact quote followed by its citation',
  timeline: '"- **time or date:** event" lines in order',
};
