import { FileType2, Presentation, Table2, PenTool, Clapperboard } from 'lucide-react';

export type DocType = 'memo' | 'slides' | 'sheet' | 'whiteboard' | 'animation';

export const DOC_META: Record<DocType, { label: string; plural: string; icon: typeof FileType2; color: string; placeholder: string; blurb: string }> = {
  memo: {
    label: 'Document',
    plural: 'Documents & memos',
    icon: FileType2,
    color: 'text-sky-400',
    placeholder: 'A one-page guide to our house for the pet sitter: feeding times, the vet’s number and the tricky back door…',
    blurb: 'Memos, letters, briefs and reports. Exports to Word and PDF.',
  },
  slides: {
    label: 'Slides',
    plural: 'Slide decks',
    icon: Presentation,
    color: 'text-amber-400',
    placeholder: 'A 10-slide deck pitching our new e-discovery workflow to the partners, with a cost chart…',
    blurb: 'Presentations with real charts and speaker notes. Exports to PowerPoint and PDF.',
  },
  sheet: {
    label: 'Spreadsheet',
    plural: 'Spreadsheets',
    icon: Table2,
    color: 'text-emerald-400',
    placeholder: 'A settlement calculator: damages by category, interest at 5%, fee split, net to client…',
    blurb: 'Live formulas across sheets. Exports to Excel with formulas intact.',
  },
  whiteboard: {
    label: 'Whiteboard',
    plural: 'Whiteboards',
    icon: PenTool,
    color: 'text-violet-400',
    placeholder: 'A timeline of our kitchen renovation from first quote to first dinner, with the payment dates highlighted…',
    blurb: 'Flowcharts, timelines, mind maps and diagrams you can keep drawing on.',
  },
  animation: {
    label: 'Animation',
    plural: 'Animations',
    icon: Clapperboard,
    color: 'text-pink-400',
    placeholder: 'A 6-second looping logo reveal with particles forming the word ATLAS…',
    blurb: 'Code-driven motion graphics. Export HTML or record a video.',
  },
};

export const DOC_TYPES = Object.keys(DOC_META) as DocType[];

/** Editor contract shared by every document type. */
export interface EditorProps<T = any> {
  content: T;
  onChange: (next: T) => void;
  title: string;
  docId: string;
  /** Hand extra state to the page (e.g. the active sheet for CSV export). */
  onMeta?: (m: Record<string, any>) => void;
}
