import { useState, type ReactNode } from 'react';
import {
  Brain,
  ChevronRight,
  FileCode2,
  FilePlus2,
  FileX2,
  FolderTree,
  Globe,
  Search,
  SquareTerminal,
  Wrench,
  BookOpen,
  Bot,
  AlertTriangle,
  Pencil,
  Database,
  Sparkles,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import type { TimelineItem } from '../lib/useRun';
import { Markdown } from './Markdown';
import { cx, Dots } from './ui';

const TOOL_META: Record<string, { icon: ReactNode; verb: string; arg?: (i: any) => string }> = {
  write_file: { icon: <FilePlus2 className="size-3.5" />, verb: 'Wrote', arg: (i) => i.path },
  edit_file: { icon: <Pencil className="size-3.5" />, verb: 'Edited', arg: (i) => i.path },
  read_file: { icon: <FileCode2 className="size-3.5" />, verb: 'Read', arg: (i) => i.path },
  delete_file: { icon: <FileX2 className="size-3.5" />, verb: 'Deleted', arg: (i) => i.path },
  list_files: { icon: <FolderTree className="size-3.5" />, verb: 'Listed files', arg: (i) => i.dir ?? '' },
  search_files: { icon: <Search className="size-3.5" />, verb: 'Searched code for', arg: (i) => i.pattern },
  run_command: { icon: <SquareTerminal className="size-3.5" />, verb: 'Ran', arg: (i) => i.command },
  web_search: { icon: <Search className="size-3.5" />, verb: 'Searched', arg: (i) => i.query },
  fetch_url: { icon: <Globe className="size-3.5" />, verb: 'Read', arg: (i) => i.url },
  load_skill: { icon: <BookOpen className="size-3.5" />, verb: 'Loaded skill', arg: (i) => i.name },
  recall: { icon: <Database className="size-3.5" />, verb: 'Recalled', arg: (i) => i.query },
  remember: { icon: <Database className="size-3.5" />, verb: 'Remembered', arg: (i) => i.content },
  spawn_subagent: { icon: <Bot className="size-3.5" />, verb: 'Delegated', arg: (i) => i.task },
  run_javascript: { icon: <SquareTerminal className="size-3.5" />, verb: 'Ran JavaScript' },
  run_python: { icon: <SquareTerminal className="size-3.5" />, verb: 'Ran Python' },
  deep_research: { icon: <Sparkles className="size-3.5" />, verb: 'Researched', arg: (i) => i.question },
  Read: { icon: <FileCode2 className="size-3.5" />, verb: 'Read', arg: (i) => i.file_path },
  Write: { icon: <FilePlus2 className="size-3.5" />, verb: 'Wrote', arg: (i) => i.file_path },
  Edit: { icon: <Pencil className="size-3.5" />, verb: 'Edited', arg: (i) => i.file_path },
  Bash: { icon: <SquareTerminal className="size-3.5" />, verb: 'Ran', arg: (i) => i.command },
};

function ToolRow({ t }: { t: NonNullable<TimelineItem['tool']> }) {
  const [open, setOpen] = useState(false);
  const meta = TOOL_META[t.name] ?? { icon: <Wrench className="size-3.5" />, verb: t.name.replace(/^mcp__/, '').replace(/__/g, ' › ') };
  const arg = meta.arg?.(t.input ?? {}) ?? '';
  return (
    <div className="rounded-lg border border-line/70 bg-panel2/40">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs">
        <span className={cx('shrink-0', t.isError ? 'text-bad' : 'text-mute')}>{meta.icon}</span>
        <span className="shrink-0 text-mute">{meta.verb}</span>
        <span className="truncate font-mono text-[11px] text-ink/90">{arg}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {!t.done ? <Dots /> : t.isError ? <XCircle className="size-3.5 text-bad" /> : <CheckCircle2 className="size-3.5 text-good/80" />}
          <ChevronRight className={cx('size-3.5 text-faint transition', open && 'rotate-90')} />
        </span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-line/70 px-2.5 py-2">
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] text-mute">{JSON.stringify(t.input, null, 2)}</pre>
          {t.output != null && (
            <pre className={cx('max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px]', t.isError ? 'text-bad' : 'text-ink/80')}>{t.output}</pre>
          )}
        </div>
      )}
    </div>
  );
}

function Reasoning({ text, live }: { text: string; live?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-xs">
      <button onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1.5 text-mute hover:text-ink">
        <Brain className="size-3.5" />
        {live ? 'Thinking…' : 'Thought process'}
        <ChevronRight className={cx('size-3 transition', open && 'rotate-90')} />
      </button>
      {open && <div className="mt-1.5 whitespace-pre-wrap border-l-2 border-line pl-3 text-[12px] leading-relaxed text-mute">{text}</div>}
    </div>
  );
}

/** Renders a folded run timeline: prose, thinking, tool calls, sub-agents, notices. */
export function Timeline({ items, running, hideChannels }: { items: TimelineItem[]; running?: boolean; hideChannels?: boolean }) {
  const visible = hideChannels ? items.filter((i) => !i.channel) : items;
  return (
    <div className="space-y-2.5">
      {visible.map((it, i) => {
        const nested = !!it.channel && it.channel.startsWith('sub-');
        const wrap = (n: ReactNode) => (nested ? <div className="ml-4 border-l border-dashed border-line pl-3">{n}</div> : n);
        switch (it.kind) {
          case 'text':
            return <div key={i}>{wrap(<Markdown>{it.text ?? ''}</Markdown>)}</div>;
          case 'reasoning':
            return <div key={i}>{wrap(<Reasoning text={it.text ?? ''} live={running && i === visible.length - 1} />)}</div>;
          case 'tool':
            return <div key={i}>{wrap(<ToolRow t={it.tool!} />)}</div>;
          case 'notice':
            return (
              <div key={i} className="flex items-start gap-2 rounded-lg border border-warn/25 bg-warn/5 px-2.5 py-1.5 text-xs text-warn">
                <AlertTriangle className="mt-px size-3.5 shrink-0" />
                {it.text}
              </div>
            );
          case 'subagent': {
            const ev = it.event!;
            return (
              <div key={i} className="ml-4 flex items-start gap-2 text-xs text-mute">
                <Bot className="mt-px size-3.5 shrink-0 text-accent" />
                <span>
                  {ev.phase === 'start' ? 'Sub-agent started: ' : 'Sub-agent finished: '}
                  <span className="text-ink/80">{String(ev.task).slice(0, 160)}</span>
                </span>
              </div>
            );
          }
          default:
            return null;
        }
      })}
      {running && (
        <div className="flex items-center gap-2 pt-1 text-xs text-mute">
          <Dots />
        </div>
      )}
    </div>
  );
}
