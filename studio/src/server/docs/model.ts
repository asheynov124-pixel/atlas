/**
 * Content models for every document type, plus normalizers that turn whatever a model
 * returned into something the editors can always render. A bad AI reply must never
 * produce a document that crashes the editor.
 */
import { parseAddr, type SheetData, type CellData } from './formula.js';

export type DocType = 'memo' | 'slides' | 'sheet' | 'whiteboard' | 'animation';
export const DOC_TYPES: DocType[] = ['memo', 'slides', 'sheet', 'whiteboard', 'animation'];

export interface MemoContent {
  markdown: string;
  style: 'modern' | 'legal';
  header?: { to?: string; from?: string; date?: string; re?: string; cc?: string };
}

export type SlideLayout = 'title' | 'bullets' | 'two-column' | 'quote' | 'chart' | 'image' | 'section';
export interface ChartSpec {
  type: 'bar' | 'line' | 'pie';
  labels: string[];
  series: { name: string; values: number[] }[];
  title?: string;
}
export interface Slide {
  id: string;
  layout: SlideLayout;
  title: string;
  subtitle?: string;
  bullets?: string[];
  left?: string[];
  right?: string[];
  leftTitle?: string;
  rightTitle?: string;
  quote?: string;
  attribution?: string;
  chart?: ChartSpec;
  image?: string; // URL
  notes?: string;
}
export interface SlidesContent {
  theme: string;
  slides: Slide[];
}

export interface SheetContent {
  sheets: SheetData[];
}

export interface WhiteboardContent {
  /** Excalidraw elements (full) once the client has converted/edited them. */
  elements: any[];
  appState: { viewBackgroundColor?: string };
  files: Record<string, any>;
  /** Skeleton from the AI, converted client-side on first open. */
  skeleton?: any[];
}

export interface AnimationContent {
  html: string;
  aspect: '16:9' | '9:16' | '1:1';
  duration: number; // seconds
}

export type DocContent = MemoContent | SlidesContent | SheetContent | WhiteboardContent | AnimationContent;

export const SLIDE_THEMES = ['midnight', 'paper', 'ocean', 'ember', 'forest', 'mono', 'legal'] as const;

const str = (v: unknown, max = 2000): string => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);
const strArr = (v: unknown, maxItems = 8, maxLen = 300): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : [])
    .map((x) => str(x, maxLen).replace(/^\s*[-*•]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, maxItems);
let sid = 0;
const slideId = () => `s${Date.now().toString(36)}${(sid++).toString(36)}`;

export function blankContent(type: DocType): DocContent {
  switch (type) {
    case 'memo':
      return { markdown: '# Untitled\n\nStart writing…\n', style: 'modern' };
    case 'slides':
      return { theme: 'midnight', slides: [{ id: slideId(), layout: 'title', title: 'Untitled presentation', subtitle: 'Add a subtitle' }] };
    case 'sheet':
      return { sheets: [{ name: 'Sheet1', cells: {} }] };
    case 'whiteboard':
      return { elements: [], appState: { viewBackgroundColor: '#ffffff' }, files: {} };
    case 'animation':
      return { html: DEFAULT_ANIMATION, aspect: '16:9', duration: 6 };
  }
}

function normChart(c: any): ChartSpec | undefined {
  if (!c || typeof c !== 'object') return undefined;
  const labels = strArr(c.labels, 24, 60);
  const series = (Array.isArray(c.series) ? c.series : [])
    .slice(0, 6)
    .map((s: any, i: number) => ({
      name: str(s?.name, 60) || `Series ${i + 1}`,
      values: (Array.isArray(s?.values) ? s.values : []).slice(0, labels.length || 24).map((v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0)),
    }))
    .filter((s: any) => s.values.length);
  if (!labels.length || !series.length) return undefined;
  for (const s of series) while (s.values.length < labels.length) s.values.push(0);
  const type = ['bar', 'line', 'pie'].includes(c.type) ? c.type : 'bar';
  return { type, labels, series: type === 'pie' ? series.slice(0, 1) : series, title: str(c.title, 120) || undefined };
}

export function normalizeSlides(raw: any): SlidesContent {
  const theme = SLIDE_THEMES.includes(raw?.theme) ? raw.theme : 'midnight';
  const list = Array.isArray(raw?.slides) ? raw.slides : Array.isArray(raw) ? raw : [];
  const slides: Slide[] = list.slice(0, 60).map((s: any): Slide => {
    const layouts: SlideLayout[] = ['title', 'bullets', 'two-column', 'quote', 'chart', 'image', 'section'];
    let layout: SlideLayout = layouts.includes(s?.layout) ? s.layout : s?.chart ? 'chart' : s?.quote ? 'quote' : s?.left || s?.right ? 'two-column' : 'bullets';
    const chart = normChart(s?.chart);
    if (layout === 'chart' && !chart) layout = 'bullets';
    const out: Slide = {
      id: typeof s?.id === 'string' && s.id ? s.id.slice(0, 40) : slideId(),
      layout,
      title: str(s?.title, 200) || (layout === 'quote' ? '' : 'Untitled slide'),
    };
    if (s?.subtitle) out.subtitle = str(s.subtitle, 300);
    const bullets = strArr(s?.bullets, 8, 240);
    if (bullets.length) out.bullets = bullets;
    if (layout === 'two-column') {
      out.left = strArr(s?.left, 8, 240);
      out.right = strArr(s?.right, 8, 240);
      if (s?.leftTitle) out.leftTitle = str(s.leftTitle, 80);
      if (s?.rightTitle) out.rightTitle = str(s.rightTitle, 80);
    }
    if (s?.quote) out.quote = str(s.quote, 600);
    if (s?.attribution) out.attribution = str(s.attribution, 120);
    if (chart) out.chart = chart;
    if (typeof s?.image === 'string' && /^https?:\/\//.test(s.image)) out.image = s.image.slice(0, 1000);
    if (s?.notes) out.notes = str(s.notes, 4000);
    return out;
  });
  if (!slides.length) slides.push({ id: slideId(), layout: 'title', title: 'Untitled presentation' });
  return { theme, slides };
}

export function normalizeMemo(raw: any): MemoContent {
  const markdown = typeof raw === 'string' ? raw : str(raw?.markdown ?? raw?.content ?? '', 400_000);
  const style = raw?.style === 'legal' ? 'legal' : 'modern';
  const h = raw?.header;
  const header =
    h && typeof h === 'object'
      ? { to: str(h.to, 200), from: str(h.from, 200), date: str(h.date, 80), re: str(h.re, 300), cc: str(h.cc, 200) || undefined }
      : undefined;
  return { markdown: markdown || '# Untitled\n', style, ...(header ? { header } : {}) };
}

export function normalizeSheet(raw: any): SheetContent {
  const list = Array.isArray(raw?.sheets) ? raw.sheets : raw?.cells ? [raw] : [];
  const used = new Set<string>();
  const sheets: SheetData[] = list.slice(0, 20).map((s: any, i: number) => {
    let name = str(s?.name, 31).replace(/[\\/?*[\]:]/g, '').trim() || `Sheet${i + 1}`;
    while (used.has(name.toLowerCase())) name = `${name}_${i + 1}`;
    used.add(name.toLowerCase());
    const cells: Record<string, CellData> = {};
    const src = s?.cells && typeof s.cells === 'object' ? s.cells : {};
    let n = 0;
    for (const [k, v] of Object.entries<any>(src)) {
      if (n++ > 20_000) break;
      const a = parseAddr(k);
      if (!a || a.col > 200 || a.row > 5000) continue;
      const key = k.replace(/\$/g, '').toUpperCase();
      const cell: CellData = typeof v === 'object' && v !== null && !Array.isArray(v) ? { v: v.v ?? v.value ?? null } : { v };
      if (cell.v !== null && typeof cell.v !== 'string' && typeof cell.v !== 'number' && typeof cell.v !== 'boolean') cell.v = String(cell.v);
      if (typeof v === 'object' && v) {
        if (typeof v.fmt === 'string') cell.fmt = v.fmt.slice(0, 40);
        if (v.bold) cell.bold = true;
        if (['left', 'center', 'right'].includes(v.align)) cell.align = v.align;
      }
      cells[key] = cell;
    }
    const out: SheetData = { name, cells };
    if (s?.colWidths && typeof s.colWidths === 'object') {
      out.colWidths = {};
      for (const [c, w] of Object.entries<any>(s.colWidths)) if (/^[A-Z]{1,3}$/.test(c) && Number(w) > 20) out.colWidths[c] = Math.min(600, Number(w));
    }
    return out;
  });
  if (!sheets.length) sheets.push({ name: 'Sheet1', cells: {} });
  return { sheets };
}

export function normalizeWhiteboard(raw: any): WhiteboardContent {
  if (Array.isArray(raw?.skeleton) || (Array.isArray(raw?.elements) && raw.elements.some((e: any) => e && e.version == null))) {
    const skel = (Array.isArray(raw.skeleton) ? raw.skeleton : raw.elements).filter((e: any) => e && typeof e === 'object' && typeof e.type === 'string').slice(0, 400);
    return { elements: [], appState: { viewBackgroundColor: raw?.appState?.viewBackgroundColor ?? '#ffffff' }, files: {}, skeleton: skel.map(cleanSkeleton) };
  }
  return {
    elements: Array.isArray(raw?.elements) ? raw.elements.slice(0, 10_000) : [],
    appState: { viewBackgroundColor: typeof raw?.appState?.viewBackgroundColor === 'string' ? raw.appState.viewBackgroundColor : '#ffffff' },
    files: raw?.files && typeof raw.files === 'object' ? raw.files : {},
  };
}

const SKEL_TYPES = new Set(['rectangle', 'ellipse', 'diamond', 'text', 'arrow', 'line', 'frame']);
function cleanSkeleton(e: any): any {
  const type = SKEL_TYPES.has(e.type) ? e.type : 'rectangle';
  const num = (v: any, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const out: any = { type, x: num(e.x, 0), y: num(e.y, 0) };
  if (e.id) out.id = String(e.id).slice(0, 60);
  if (type !== 'text' && type !== 'arrow' && type !== 'line' && type !== 'frame') {
    out.width = Math.max(20, num(e.width, 180));
    out.height = Math.max(20, num(e.height, 80));
  }
  if (type === 'text') {
    out.text = str(e.text, 500) || ' ';
    if (e.fontSize) out.fontSize = Math.min(72, Math.max(10, num(e.fontSize, 20)));
  }
  if (e.label && type !== 'text') out.label = { text: str(e.label?.text ?? e.label, 300) };
  for (const k of ['backgroundColor', 'strokeColor', 'fillStyle', 'strokeStyle', 'roundness']) if (e[k] != null) out[k] = e[k];
  if (type === 'arrow' || type === 'line') {
    if (e.width != null) out.width = num(e.width, 100);
    if (e.height != null) out.height = num(e.height, 0);
    if (e.start?.id) out.start = { id: String(e.start.id) };
    if (e.end?.id) out.end = { id: String(e.end.id) };
    if (e.endArrowhead !== undefined) out.endArrowhead = e.endArrowhead;
  }
  if (type === 'frame') {
    out.children = Array.isArray(e.children) ? e.children.map(String) : [];
    if (e.name) out.name = str(e.name, 80);
  }
  return out;
}

export function normalizeAnimation(raw: any): AnimationContent {
  let html = typeof raw === 'string' ? raw : str(raw?.html ?? '', 500_000);
  const fence = html.match(/```(?:html)?\s*([\s\S]*?)```/);
  if (fence) html = fence[1];
  if (!/<html|<body|<canvas|<svg|<div/i.test(html)) html = DEFAULT_ANIMATION;
  const aspect = ['16:9', '9:16', '1:1'].includes(raw?.aspect) ? raw.aspect : '16:9';
  const duration = Math.min(120, Math.max(1, Number(raw?.duration) || 8));
  return { html, aspect, duration };
}

export function normalize(type: DocType, raw: any): DocContent {
  switch (type) {
    case 'memo':
      return normalizeMemo(raw);
    case 'slides':
      return normalizeSlides(raw);
    case 'sheet':
      return normalizeSheet(raw);
    case 'whiteboard':
      return normalizeWhiteboard(raw);
    case 'animation':
      return normalizeAnimation(raw);
  }
}

export const DEFAULT_ANIMATION = `<!doctype html>
<html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:#0b0c10;overflow:hidden}
canvas{display:block;width:100%;height:100%}
</style></head><body><canvas id="c"></canvas><script>
const c=document.getElementById('c'),x=c.getContext('2d');
function size(){c.width=innerWidth*devicePixelRatio;c.height=innerHeight*devicePixelRatio}
size();addEventListener('resize',size);
const t0=performance.now();
function frame(t){const s=(t-t0)/1000,w=c.width,h=c.height;
x.fillStyle='#0b0c10';x.fillRect(0,0,w,h);
for(let i=0;i<40;i++){const a=s*0.6+i*0.157,r=Math.min(w,h)*(0.12+0.008*i);
x.beginPath();x.arc(w/2+Math.cos(a)*r,h/2+Math.sin(a*1.3)*r,6*devicePixelRatio,0,7);
x.fillStyle='hsl('+(250+i*3)+',90%,65%)';x.fill()}
x.fillStyle='#e7e9ef';x.font=Math.round(Math.min(28*devicePixelRatio,w/30))+'px Inter,system-ui';x.textAlign='center';
x.fillText('Describe an animation and Atlas will make it',w/2,h-40*devicePixelRatio);
requestAnimationFrame(frame)}
requestAnimationFrame(frame);
</script></body></html>`;
