import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { chartSvg } from '../../../server/docs/chart';
import { theme as getTheme } from '../../../server/docs/themes';

export interface Slide {
  id: string;
  layout: 'title' | 'bullets' | 'two-column' | 'quote' | 'chart' | 'image' | 'section';
  title: string;
  subtitle?: string;
  bullets?: string[];
  left?: string[];
  right?: string[];
  leftTitle?: string;
  rightTitle?: string;
  quote?: string;
  attribution?: string;
  chart?: { type: 'bar' | 'line' | 'pie'; labels: string[]; series: { name: string; values: number[] }[]; title?: string };
  image?: string;
  notes?: string;
}

const W = 1280;
const H = 720;

/** Fit a 1280×720 design surface into whatever width the parent gives it. */
export function useFit() {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setScale(Math.min(r.width / W, r.height ? r.height / H : Infinity));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, scale };
}

type EditFn = (patch: Partial<Slide>) => void;

function Editable({ value, onCommit, className, style, as: Tag = 'div', placeholder }: { value: string; onCommit?: (v: string) => void; className?: string; style?: CSSProperties; as?: any; placeholder?: string }) {
  if (!onCommit)
    return (
      <Tag className={className} style={style}>
        {value}
      </Tag>
    );
  return (
    <Tag
      className={`${className ?? ''} cursor-text rounded outline-none focus:ring-2 focus:ring-[color:var(--slide-accent)]/50 empty:before:opacity-40 empty:before:content-[attr(data-ph)]`}
      style={style}
      data-ph={placeholder}
      contentEditable
      suppressContentEditableWarning
      onBlur={(e: any) => {
        const v = e.currentTarget.innerText.replace(/\n+$/, '');
        if (v !== value) onCommit(v);
      }}
      onKeyDown={(e: any) => {
        if (e.key === 'Escape') e.currentTarget.blur();
      }}
    >
      {value}
    </Tag>
  );
}

function BulletList({ items, size, onCommit, color, accent }: { items?: string[]; size: number; onCommit?: (v: string[]) => void; color: string; accent: string }) {
  const list = items ?? [];
  return (
    <ul style={{ fontSize: size, lineHeight: 1.45, color, paddingLeft: '1.1em', margin: 0 }}>
      {list.map((b, i) => (
        <li key={i} style={{ margin: '0.25em 0', listStyle: 'disc' }}>
          <Editable
            as="span"
            value={b}
            onCommit={
              onCommit
                ? (v) => {
                    const next = [...list];
                    if (v.trim()) next[i] = v.trim();
                    else next.splice(i, 1);
                    onCommit(next);
                  }
                : undefined
            }
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * Renders one slide at 1280×720 and scales it. Pass `onEdit` to enable in-place editing of
 * titles, subtitles, bullets and quotes.
 */
export function SlideCanvas({ slide, themeId, index, total, onEdit, className }: { slide: Slide; themeId: string; index?: number; total?: number; onEdit?: EditFn; className?: string }) {
  const { ref, scale } = useFit();
  const t = getTheme(themeId);
  const e = onEdit;
  const pad = { padding: '64px 80px' };
  const h2 = (
    <Editable
      value={slide.title}
      placeholder="Slide title"
      onCommit={e ? (v) => e({ title: v }) : undefined}
      style={{ fontFamily: t.titleFont, fontSize: 44, fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.15, color: t.ink, marginBottom: 32 }}
    />
  );
  let body: React.ReactNode;
  switch (slide.layout) {
    case 'title':
    case 'section':
      body = (
        <div style={{ ...pad, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: slide.layout === 'title' ? 'center' : 'flex-start', textAlign: slide.layout === 'title' ? 'center' : 'left' }}>
          {slide.layout === 'section' && <div style={{ color: t.accent, textTransform: 'uppercase', letterSpacing: '0.18em', fontSize: 18, marginBottom: 16 }}>Section</div>}
          <Editable value={slide.title} placeholder="Title" onCommit={e ? (v) => e({ title: v }) : undefined} style={{ fontFamily: t.titleFont, fontSize: 76, fontWeight: 750, lineHeight: 1.04, letterSpacing: '-0.025em', color: t.ink }} />
          <Editable value={slide.subtitle ?? ''} placeholder="Subtitle" onCommit={e ? (v) => e({ subtitle: v }) : undefined} style={{ fontSize: 28, color: t.mute, marginTop: 24 }} />
          {slide.layout === 'title' && <div style={{ width: 110, height: 7, borderRadius: 4, marginTop: 36, background: `linear-gradient(90deg, ${t.accent}, ${t.accent2})` }} />}
        </div>
      );
      break;
    case 'quote':
      body = (
        <div style={{ ...pad, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
          <div style={{ fontFamily: t.titleFont, fontSize: 120, lineHeight: 0.6, color: t.accent }}>“</div>
          <Editable value={slide.quote ?? slide.title} placeholder="Quote" onCommit={e ? (v) => e({ quote: v }) : undefined} style={{ fontFamily: t.titleFont, fontSize: 46, lineHeight: 1.3, color: t.ink, maxWidth: 1000 }} />
          <Editable value={slide.attribution ?? ''} placeholder="— Who said it" onCommit={e ? (v) => e({ attribution: v }) : undefined} style={{ fontSize: 24, color: t.mute, marginTop: 28 }} />
        </div>
      );
      break;
    case 'two-column':
      body = (
        <div style={pad}>
          {h2}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 56 }}>
            {(['left', 'right'] as const).map((side) => (
              <div key={side}>
                <Editable
                  value={(side === 'left' ? slide.leftTitle : slide.rightTitle) ?? ''}
                  placeholder="Column heading"
                  onCommit={e ? (v) => e(side === 'left' ? { leftTitle: v } : { rightTitle: v }) : undefined}
                  style={{ fontFamily: t.titleFont, fontSize: 26, fontWeight: 650, color: t.accent, marginBottom: 12 }}
                />
                <BulletList items={slide[side]} size={26} color={t.ink} accent={t.accent} onCommit={e ? (v) => e({ [side]: v }) : undefined} />
              </div>
            ))}
          </div>
        </div>
      );
      break;
    case 'chart':
      body = (
        <div style={{ ...pad, height: '100%', display: 'flex', flexDirection: 'column' }}>
          {h2}
          <div style={{ flex: 1, display: 'flex', gap: 40, minHeight: 0 }}>
            <div
              style={{ flex: slide.bullets?.length ? 1.6 : 1, minHeight: 0 }}
              dangerouslySetInnerHTML={{
                __html: slide.chart ? chartSvg(slide.chart, { colors: t.chart, ink: t.ink, mute: t.mute, grid: t.grid, font: t.bodyFont, width: slide.bullets?.length ? 700 : 1100, height: 480 }) : '',
              }}
            />
            {!!slide.bullets?.length && (
              <div style={{ flex: 1 }}>
                <BulletList items={slide.bullets} size={24} color={t.ink} accent={t.accent} onCommit={e ? (v) => e({ bullets: v }) : undefined} />
              </div>
            )}
          </div>
        </div>
      );
      break;
    case 'image':
      body = (
        <div style={{ ...pad, height: '100%', display: 'flex', flexDirection: 'column' }}>
          {h2}
          <div style={{ flex: 1, minHeight: 0, display: 'flex', justifyContent: 'center' }}>
            {slide.image ? <img src={slide.image} alt="" style={{ maxHeight: '100%', maxWidth: '100%', objectFit: 'contain', borderRadius: 10 }} /> : <div style={{ color: t.mute, fontSize: 22, alignSelf: 'center' }}>Add an image URL in the inspector</div>}
          </div>
        </div>
      );
      break;
    default:
      body = (
        <div style={pad}>
          {h2}
          {(slide.subtitle || e) && <Editable value={slide.subtitle ?? ''} placeholder={e ? 'Optional subtitle' : ''} onCommit={e ? (v) => e({ subtitle: v }) : undefined} style={{ fontSize: 26, color: t.mute, marginTop: -16, marginBottom: 24 }} />}
          <BulletList items={slide.bullets} size={30} color={t.ink} accent={t.accent} onCommit={e ? (v) => e({ bullets: v }) : undefined} />
        </div>
      );
  }
  return (
    <div ref={ref} className={`relative w-full overflow-hidden ${className ?? ''}`} style={{ aspectRatio: '16 / 9' }}>
      <div
        style={
          {
            width: W,
            height: H,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            background: t.bg,
            color: t.ink,
            fontFamily: t.bodyFont,
            position: 'absolute',
            left: 0,
            top: 0,
            '--slide-accent': t.accent,
          } as CSSProperties
        }
      >
        {body}
        {index != null && total != null && <div style={{ position: 'absolute', right: 40, bottom: 28, fontSize: 15, color: t.mute }}>{`${index + 1} / ${total}`}</div>}
      </div>
    </div>
  );
}
