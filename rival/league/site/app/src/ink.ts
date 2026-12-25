// Small shared tools for the night pages: escaping, plain numbers, seeded wobble, drawing at the right size.
export const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const n0 = (v: number) => Math.round(v).toLocaleString('en-GB');
export const words = (n: number) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][n] ?? n0(n);
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const noise = (seed: number) => { let r = (seed * 2654435761) >>> 0 || 1; return () => { r ^= r << 13; r >>>= 0; r ^= r >>> 17; r ^= r << 5; r >>>= 0; return r / 4294967296; }; };
export const dpr = () => Math.min(2, window.devicePixelRatio || 1);
/** Placeholder or empty text counts as no text at all. */
export const said = (s: any) => (typeof s === 'string' && s.trim() && !/^SAMPLE/.test(s) ? s.trim() : '');
export function paper(cv: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D { const d = dpr(); cv.width = Math.round(w * d); cv.height = Math.round(h * d); cv.style.width = w + 'px'; cv.style.height = h + 'px'; const g = cv.getContext('2d')!; g.setTransform(d, 0, 0, d, 0, 0); g.lineCap = 'round'; g.lineJoin = 'round'; return g; }
/** Calls back whenever the element has a width, and again when the width changes; 0 means it was hidden. */
export function sized(el: HTMLElement, f: (w: number) => void) { let last = -1; new ResizeObserver(() => { const w = Math.floor(el.clientWidth); if (w !== last) { last = w; f(w); } }).observe(el); }
export const make = <T extends HTMLElement = HTMLElement>(html: string) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild as T; };
export const clock = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
