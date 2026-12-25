// Names cut the way a banknote cuts its value: ruled face, white inline, hatched shadow.
export interface Cut { text: string; x: number; y: number; size: number; anchor: string }
export function drawPlates(svg: SVGSVGElement, cuts: Cut[]) {
  const tidy = (t: string) => t.replace(/[<&]/g, ''); let defs = `<pattern id="sh" width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><rect width="2.6" height="1.25" fill="#18332b"/></pattern>`, body = '';
  cuts.forEach(({ text, x, y, size, anchor }, q) => { const base = y + size * 0.74; let r = ''; const n = Math.round(size / 3.1), top = base - size * 0.76; for (let i = 0; i < n + 4; i++) { const p = Math.min(1, i / n), th = (0.24 + 0.72 * p ** 0.8) * (size / n); r += `<rect x="-50" y="${(top + (i * size) / n).toFixed(2)}" width="3000" height="${th.toFixed(2)}"/>`; }
    const T = (dx: number, dy: number, a: string) => `<text x="${x + dx}" y="${base + dy}" text-anchor="${anchor}" font-family="Imbue" font-weight="900" font-size="${size}" ${a}>${tidy(text)}</text>`; const s = Math.max(4, size * 0.036);
    defs += `<clipPath id="nm${q}">${T(0, 0, '')}</clipPath>`; body += `${[1, 0.75, 0.5, 0.25].map((k) => T(s * k, s * k, 'fill="url(#sh)" stroke="url(#sh)" stroke-width="1"')).join('')}${T(0, 0, `fill="#dee8da" stroke="#dee8da" stroke-width="${Math.max(4, size * 0.03)}" stroke-linejoin="round"`)}<g clip-path="url(#nm${q})" fill="#18332b">${r}</g>${T(0, 0, `fill="none" stroke="#18332b" stroke-width="${Math.max(1.3, size / 130)}"`)}`; });
  svg.innerHTML = `<defs>${defs}</defs>${body}`;
}
