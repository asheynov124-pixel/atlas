/**
 * Dependency-free SVG chart renderer shared by the slide editor (browser) and the print/PDF
 * view (server). Bar, line and pie with axis ticks and a legend.
 */
export interface ChartData {
  type: 'bar' | 'line' | 'pie';
  labels: string[];
  series: { name: string; values: number[] }[];
  title?: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function niceStep(range: number) {
  const raw = range / 5;
  const p = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}

function fmt(n: number) {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(n * 100) / 100);
}

export function chartSvg(c: ChartData, opts: { width?: number; height?: number; colors: string[]; ink: string; mute: string; grid: string; font?: string }): string {
  const W = opts.width ?? 800;
  const H = opts.height ?? 420;
  const font = opts.font ?? 'Inter, system-ui, sans-serif';
  const colors = opts.colors;
  const legendH = c.series.length > 1 || c.type === 'pie' ? 28 : 0;
  const parts: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="100%" font-family="${esc(font)}">`];

  if (c.type === 'pie') {
    const s = c.series[0];
    const total = s.values.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    const cx = W * 0.36;
    const cy = (H - legendH) / 2 + 4;
    const r = Math.min(W * 0.3, (H - legendH) / 2 - 12);
    let a0 = -Math.PI / 2;
    s.values.forEach((v, i) => {
      const frac = Math.max(0, v) / total;
      const a1 = a0 + frac * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const x0 = cx + r * Math.cos(a0);
      const y0 = cy + r * Math.sin(a0);
      const x1 = cx + r * Math.cos(a1);
      const y1 = cy + r * Math.sin(a1);
      const path = frac >= 0.9999 ? `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0` : `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} Z`;
      parts.push(`<path d="${path}" fill="${colors[i % colors.length]}" stroke="${opts.grid}" stroke-width="1.5"/>`);
      if (frac > 0.05) {
        const am = (a0 + a1) / 2;
        parts.push(`<text x="${cx + r * 0.65 * Math.cos(am)}" y="${cy + r * 0.65 * Math.sin(am) + 5}" text-anchor="middle" font-size="15" font-weight="600" fill="#fff">${Math.round(frac * 100)}%</text>`);
      }
      a0 = a1;
    });
    // Legend on the right
    c.labels.forEach((l, i) => {
      const y = 40 + i * 30;
      if (y > H - 20) return;
      parts.push(`<rect x="${W * 0.7}" y="${y - 12}" width="14" height="14" rx="3" fill="${colors[i % colors.length]}"/>`);
      parts.push(`<text x="${W * 0.7 + 22}" y="${y}" font-size="15" fill="${opts.ink}">${esc(l)} · ${fmt(s.values[i] ?? 0)}</text>`);
    });
    parts.push('</svg>');
    return parts.join('');
  }

  const all = c.series.flatMap((s) => s.values);
  const max = Math.max(0, ...all);
  const min = Math.min(0, ...all);
  const step = niceStep(max - min || 1);
  const top = Math.ceil(max / step) * step || step;
  const bottom = Math.floor(min / step) * step;
  const padL = 56;
  const padR = 16;
  const padT = 12;
  const padB = 40 + legendH;
  const pw = W - padL - padR;
  const ph = H - padT - padB;
  const y = (v: number) => padT + ph - ((v - bottom) / (top - bottom || 1)) * ph;
  for (let v = bottom; v <= top + 1e-9; v += step) {
    parts.push(`<line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}" stroke="${opts.grid}" stroke-width="1"/>`);
    parts.push(`<text x="${padL - 8}" y="${y(v) + 4}" text-anchor="end" font-size="13" fill="${opts.mute}">${fmt(v)}</text>`);
  }
  const n = c.labels.length || 1;
  const band = pw / n;
  c.labels.forEach((l, i) => {
    const lx = padL + band * (i + 0.5);
    const label = l.length > 14 ? `${l.slice(0, 13)}…` : l;
    parts.push(`<text x="${lx}" y="${padT + ph + 22}" text-anchor="middle" font-size="13" fill="${opts.mute}">${esc(label)}</text>`);
  });
  if (c.type === 'bar') {
    const k = c.series.length;
    const bw = Math.min(56, (band * 0.72) / k);
    c.series.forEach((s, si) => {
      s.values.forEach((v, i) => {
        const x = padL + band * (i + 0.5) - (bw * k) / 2 + si * bw;
        const y0 = y(Math.max(0, v));
        const h = Math.abs(y(v) - y(0));
        parts.push(`<rect x="${x + 1}" y="${y0}" width="${bw - 2}" height="${Math.max(1, h)}" rx="3" fill="${colors[si % colors.length]}"/>`);
      });
    });
  } else {
    c.series.forEach((s, si) => {
      const pts = s.values.map((v, i) => `${padL + band * (i + 0.5)},${y(v)}`).join(' ');
      parts.push(`<polyline points="${pts}" fill="none" stroke="${colors[si % colors.length]}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`);
      s.values.forEach((v, i) => parts.push(`<circle cx="${padL + band * (i + 0.5)}" cy="${y(v)}" r="4" fill="${colors[si % colors.length]}"/>`));
    });
  }
  if (legendH) {
    let lx = padL;
    c.series.forEach((s, i) => {
      parts.push(`<rect x="${lx}" y="${H - 20}" width="12" height="12" rx="3" fill="${colors[i % colors.length]}"/>`);
      parts.push(`<text x="${lx + 18}" y="${H - 10}" font-size="13" fill="${opts.ink}">${esc(s.name)}</text>`);
      lx += 34 + s.name.length * 7.5;
    });
  }
  parts.push('</svg>');
  return parts.join('');
}
