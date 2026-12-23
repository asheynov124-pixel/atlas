import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Copy, Maximize2, Plus, Trash2, X, LayoutTemplate, StickyNote } from 'lucide-react';
import { SlideCanvas, type Slide } from './SlideCanvas';
import { THEMES } from '../../../server/docs/themes';
import { Button, Field, Input, Select, Textarea, cx } from '../ui';
import type { EditorProps } from './meta';

interface Deck {
  theme: string;
  slides: Slide[];
}

const LAYOUTS: { id: Slide['layout']; label: string }[] = [
  { id: 'title', label: 'Title' },
  { id: 'bullets', label: 'Bullets' },
  { id: 'two-column', label: 'Two columns' },
  { id: 'chart', label: 'Chart' },
  { id: 'quote', label: 'Quote' },
  { id: 'image', label: 'Image' },
  { id: 'section', label: 'Section break' },
];

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function blankSlide(layout: Slide['layout']): Slide {
  const base: Slide = { id: newId(), layout, title: layout === 'quote' ? '' : 'New slide' };
  if (layout === 'bullets') base.bullets = ['First point', 'Second point'];
  if (layout === 'two-column') Object.assign(base, { leftTitle: 'Before', rightTitle: 'After', left: ['Point'], right: ['Point'] });
  if (layout === 'chart') Object.assign(base, { chart: { type: 'bar', labels: ['A', 'B', 'C'], series: [{ name: 'Series 1', values: [3, 5, 2] }] } });
  if (layout === 'quote') Object.assign(base, { quote: 'A memorable line.', attribution: 'Someone' });
  return base;
}

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export default function SlidesEditor({ content, onChange }: EditorProps<Deck>) {
  const [cur, setCur] = useState(0);
  const [presenting, setPresenting] = useState(false);
  const [panel, setPanel] = useState<'inspector' | 'notes' | null>(() => (window.innerWidth >= 1100 ? 'inspector' : null));
  const slides = content.slides;
  const i = Math.min(cur, slides.length - 1);
  const slide = slides[i];

  const setSlides = (next: Slide[]) => onChange({ ...content, slides: next });
  const edit = useCallback(
    (patch: Partial<Slide>) => {
      const next = content.slides.slice();
      next[i] = { ...next[i], ...patch };
      onChange({ ...content, slides: next });
    },
    [content, i, onChange],
  );
  const add = (layout: Slide['layout']) => {
    const next = slides.slice();
    next.splice(i + 1, 0, blankSlide(layout));
    setSlides(next);
    setCur(i + 1);
  };
  const move = (d: number) => {
    const j = i + d;
    if (j < 0 || j >= slides.length) return;
    const next = slides.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setSlides(next);
    setCur(j);
  };
  const remove = () => {
    if (slides.length <= 1) return;
    setSlides(slides.filter((_, k) => k !== i));
    setCur(Math.max(0, i - 1));
  };
  const duplicate = () => {
    const next = slides.slice();
    next.splice(i + 1, 0, { ...structuredClone(slide), id: newId() });
    setSlides(next);
    setCur(i + 1);
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable || presenting) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown') setCur((c) => Math.min(slides.length - 1, c + 1));
      if (e.key === 'ArrowUp' || e.key === 'PageUp') setCur((c) => Math.max(0, c - 1));
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [slides.length, presenting]);

  if (presenting) return <Presenter deck={content} start={i} onClose={(at) => (setPresenting(false), setCur(at))} />;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-1.5">
        <Select value={content.theme} onChange={(e) => onChange({ ...content, theme: e.target.value })} className="h-7 text-xs">
          {Object.values(THEMES).map((t) => (
            <option key={t.id} value={t.id}>
              Theme: {t.label}
            </option>
          ))}
        </Select>
        <AddMenu onAdd={add} />
        <div className="flex items-center gap-0.5">
          <IconBtn title="Move up" onClick={() => move(-1)} disabled={i === 0}>
            <ArrowUp className="size-3.5" />
          </IconBtn>
          <IconBtn title="Move down" onClick={() => move(1)} disabled={i === slides.length - 1}>
            <ArrowDown className="size-3.5" />
          </IconBtn>
          <IconBtn title="Duplicate" onClick={duplicate}>
            <Copy className="size-3.5" />
          </IconBtn>
          <IconBtn title="Delete slide" onClick={remove} disabled={slides.length <= 1}>
            <Trash2 className="size-3.5" />
          </IconBtn>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <Button size="sm" variant={panel === 'inspector' ? 'secondary' : 'ghost'} onClick={() => setPanel(panel === 'inspector' ? null : 'inspector')} icon={<LayoutTemplate className="size-3.5" />}>
            <span className="hidden sm:inline">Inspector</span>
          </Button>
          <Button size="sm" variant={panel === 'notes' ? 'secondary' : 'ghost'} onClick={() => setPanel(panel === 'notes' ? null : 'notes')} icon={<StickyNote className="size-3.5" />}>
            <span className="hidden sm:inline">Notes</span>
          </Button>
          <Button size="sm" variant="primary" onClick={() => setPresenting(true)} icon={<Maximize2 className="size-3.5" />}>
            Present
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Thumbnails */}
        <div className="hidden w-48 shrink-0 space-y-2 overflow-y-auto border-r border-line bg-panel/50 p-2 md:block">
          {slides.map((s, k) => (
            <button key={s.id} onClick={() => setCur(k)} className={cx('flex w-full gap-1.5 text-left', k === i ? '' : 'opacity-80 hover:opacity-100')}>
              <span className="w-4 shrink-0 pt-0.5 text-right text-[12px] text-faint">{k + 1}</span>
              <div className={cx('pointer-events-none flex-1 overflow-hidden rounded-md ring-2', k === i ? 'ring-accent' : 'ring-transparent')}>
                <SlideCanvas slide={s} themeId={content.theme} />
              </div>
            </button>
          ))}
        </div>

        {/* Stage */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-panel2/40 p-3 sm:p-6">
            <div className="w-full max-w-5xl shadow-2xl">
              <SlideCanvas key={slide.id} slide={slide} themeId={content.theme} index={i} total={slides.length} onEdit={edit} className="rounded-md" />
            </div>
          </div>
          <div className="flex items-center justify-center gap-3 border-t border-line py-1.5 text-xs text-mute md:hidden">
            <IconBtn title="Previous" onClick={() => setCur(Math.max(0, i - 1))} disabled={i === 0}>
              <ChevronLeft className="size-4" />
            </IconBtn>
            Slide {i + 1} of {slides.length}
            <IconBtn title="Next" onClick={() => setCur(Math.min(slides.length - 1, i + 1))} disabled={i === slides.length - 1}>
              <ChevronRight className="size-4" />
            </IconBtn>
          </div>
          {panel === 'notes' && (
            <div className="border-t border-line p-3">
              <Textarea rows={4} placeholder="Speaker notes — what you’ll say on this slide." value={slide.notes ?? ''} onChange={(e) => edit({ notes: e.target.value })} />
            </div>
          )}
        </div>

        {/* Inspector */}
        {panel === 'inspector' && (
          <div className="absolute inset-x-0 bottom-0 top-auto z-20 max-h-[60%] overflow-y-auto border-t border-line bg-panel p-3 lg:static lg:max-h-none lg:w-72 lg:shrink-0 lg:border-l lg:border-t-0">
            <div className="mb-3 flex items-center justify-between lg:hidden">
              <span className="text-sm font-medium">Slide {i + 1}</span>
              <button onClick={() => setPanel(null)} aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
            <Inspector key={slide.id} slide={slide} edit={edit} />
          </div>
        )}
      </div>
    </div>
  );
}

function Inspector({ slide, edit }: { slide: Slide; edit: (p: Partial<Slide>) => void }) {
  const chart = slide.chart ?? { type: 'bar' as const, labels: [], series: [] };
  const seriesText = chart.series.map((s) => `${s.name}: ${s.values.join(', ')}`).join('\n');
  return (
    <div className="space-y-3">
      <Field label="Layout">
        <Select
          className="w-full"
          value={slide.layout}
          onChange={(e) => {
            const layout = e.target.value as Slide['layout'];
            const patch: Partial<Slide> = { layout };
            if (layout === 'chart' && !slide.chart) patch.chart = { type: 'bar', labels: ['A', 'B', 'C'], series: [{ name: 'Series 1', values: [3, 5, 2] }] };
            if (layout === 'two-column' && !slide.left) Object.assign(patch, { left: slide.bullets ?? [], right: [] });
            edit(patch);
          }}
        >
          {LAYOUTS.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Title">
        <Input value={slide.title} onChange={(e) => edit({ title: e.target.value })} />
      </Field>
      {['title', 'section', 'bullets'].includes(slide.layout) && (
        <Field label="Subtitle">
          <Input value={slide.subtitle ?? ''} onChange={(e) => edit({ subtitle: e.target.value })} />
        </Field>
      )}
      {['bullets', 'chart'].includes(slide.layout) && (
        <Field label="Bullets" hint="One per line. Keep it to six, twelve words each.">
          <Textarea rows={5} value={(slide.bullets ?? []).join('\n')} onChange={(e) => edit({ bullets: lines(e.target.value) })} />
        </Field>
      )}
      {slide.layout === 'two-column' && (
        <>
          <Field label="Left heading">
            <Input value={slide.leftTitle ?? ''} onChange={(e) => edit({ leftTitle: e.target.value })} />
          </Field>
          <Field label="Left points">
            <Textarea rows={4} value={(slide.left ?? []).join('\n')} onChange={(e) => edit({ left: lines(e.target.value) })} />
          </Field>
          <Field label="Right heading">
            <Input value={slide.rightTitle ?? ''} onChange={(e) => edit({ rightTitle: e.target.value })} />
          </Field>
          <Field label="Right points">
            <Textarea rows={4} value={(slide.right ?? []).join('\n')} onChange={(e) => edit({ right: lines(e.target.value) })} />
          </Field>
        </>
      )}
      {slide.layout === 'quote' && (
        <>
          <Field label="Quote">
            <Textarea rows={3} value={slide.quote ?? ''} onChange={(e) => edit({ quote: e.target.value })} />
          </Field>
          <Field label="Attribution">
            <Input value={slide.attribution ?? ''} onChange={(e) => edit({ attribution: e.target.value })} />
          </Field>
        </>
      )}
      {slide.layout === 'image' && (
        <Field label="Image URL" hint="Paste a link to a PNG, JPG or SVG.">
          <Input value={slide.image ?? ''} onChange={(e) => edit({ image: e.target.value })} placeholder="https://…" />
        </Field>
      )}
      {slide.layout === 'chart' && (
        <>
          <Field label="Chart type">
            <Select className="w-full" value={chart.type} onChange={(e) => edit({ chart: { ...chart, type: e.target.value as any } })}>
              <option value="bar">Bar</option>
              <option value="line">Line</option>
              <option value="pie">Pie</option>
            </Select>
          </Field>
          <Field label="Labels" hint="Comma separated, e.g. Q1, Q2, Q3">
            <Input
              defaultValue={chart.labels.join(', ')}
              onBlur={(e) => edit({ chart: { ...chart, labels: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) } })}
            />
          </Field>
          <Field label="Series" hint="One per line — Name: 1, 2, 3">
            <Textarea
              rows={4}
              defaultValue={seriesText}
              onBlur={(e) =>
                edit({
                  chart: {
                    ...chart,
                    series: lines(e.target.value).map((l, k) => {
                      const [name, vals] = l.includes(':') ? [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1)] : [`Series ${k + 1}`, l];
                      return { name: name.trim(), values: vals.split(',').map((v) => Number(v.trim()) || 0) };
                    }),
                  },
                })
              }
            />
          </Field>
        </>
      )}
      <Field label="Speaker notes">
        <Textarea rows={4} value={slide.notes ?? ''} onChange={(e) => edit({ notes: e.target.value })} />
      </Field>
    </div>
  );
}

function AddMenu({ onAdd }: { onAdd: (l: Slide['layout']) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button size="sm" variant="outline" onClick={() => setOpen((o) => !o)} icon={<Plus className="size-3.5" />}>
        Slide
      </Button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-full z-40 mt-1 w-44 rounded-xl border border-line bg-panel p-1 shadow-2xl">
            {LAYOUTS.map((l) => (
              <button key={l.id} onClick={() => (onAdd(l.id), setOpen(false))} className="block w-full rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-panel2">
                {l.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function IconBtn({ children, onClick, disabled, title }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; title: string }) {
  return (
    <button title={title} aria-label={title} onClick={onClick} disabled={disabled} className="rounded-md p-1.5 text-mute hover:bg-panel2 hover:text-ink disabled:opacity-30">
      {children}
    </button>
  );
}

/** Fullscreen presenter: arrows/space/clicks to advance, N for notes, Esc to exit. */
function Presenter({ deck, start, onClose }: { deck: Deck; start: number; onClose: (at: number) => void }) {
  const [i, setI] = useState(start);
  const [notes, setNotes] = useState(false);
  const n = deck.slides.length;
  const at = useRef(start);
  at.current = i;
  const closed = useRef(false);
  useEffect(() => {
    document.documentElement.requestFullscreen?.().catch(() => {});
    const h = (e: KeyboardEvent) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) setI((x) => Math.min(n - 1, x + 1));
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) setI((x) => Math.max(0, x - 1));
      else if (e.key === 'Home') setI(0);
      else if (e.key === 'End') setI(n - 1);
      else if (e.key.toLowerCase() === 'n') setNotes((v) => !v);
      else if (e.key === 'Escape') close();
    };
    const fs = () => !document.fullscreenElement && close();
    window.addEventListener('keydown', h);
    document.addEventListener('fullscreenchange', fs);
    return () => {
      window.removeEventListener('keydown', h);
      document.removeEventListener('fullscreenchange', fs);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    onClose(at.current);
  };
  const s = deck.slides[i];
  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-black" onClick={() => setI((x) => Math.min(n - 1, x + 1))}>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div className="w-full" style={{ maxWidth: 'calc(100vh * 16 / 9)' }}>
          <SlideCanvas slide={s} themeId={deck.theme} />
        </div>
      </div>
      {notes && s.notes && <div className="max-h-[25vh] overflow-y-auto border-t border-white/10 bg-black/90 px-6 py-3 text-sm text-white/80">{s.notes}</div>}
      <div className="absolute right-3 top-3 flex gap-2 text-xs text-white/50" onClick={(e) => e.stopPropagation()}>
        <span className="py-1">
          {i + 1} / {n} · N for notes
        </span>
        <button onClick={close} className="rounded-md bg-white/10 px-2 py-1 hover:bg-white/20">
          Exit
        </button>
      </div>
    </div>
  );
}
