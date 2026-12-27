// Sanctum photo engine: every edit runs on this phone. No photo leaves the device here.
//
// render(src, params, auto) turns an ImageData into an edited ImageData:
//   1. tone per channel through lookup tables (auto levels, white balance, exposure,
//      shadows/highlights, brightness, contrast, fade)
//   2. color per pixel (saturation, vibrance, black & white, vignette)
//   3. detail (noise reduction, clarity, sharpening) from fast box blurs

export const DEFAULTS = Object.freeze({
  exposure: 0, brightness: 0, contrast: 0, highlights: 0, shadows: 0,
  warmth: 0, tint: 0, saturation: 0, vibrance: 0,
  sharpen: 0, clarity: 0, denoise: 0, vignette: 0,
  filter: 'none', rotate: 0, flip: false, aspect: 0,
});

// Each filter nudges the sliders; the user's own slider values stack on top.
export const FILTERS = [
  { id: 'none', name: 'Original', d: {} },
  { id: 'luxe', name: 'Sanctum', d: { contrast: 12, warmth: 14, vignette: 28, fade: 0.25, vibrance: 8 } },
  { id: 'vivid', name: 'Vivid', d: { saturation: 22, contrast: 16, vibrance: 14 } },
  { id: 'golden', name: 'Golden', d: { warmth: 40, highlights: -12, vignette: 22, saturation: 6 } },
  { id: 'cool', name: 'Cool', d: { warmth: -32, tint: -6, contrast: 8 } },
  { id: 'fade', name: 'Film', d: { fade: 0.7, contrast: -14, saturation: -18, warmth: 8 } },
  { id: 'noir', name: 'Noir', d: { mono: true, contrast: 28, clarity: 18, vignette: 30 } },
  { id: 'silver', name: 'Silver', d: { mono: true, contrast: 8, fade: 0.35, highlights: -10 } },
];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function effective(p) {
  const f = (FILTERS.find((x) => x.id === p.filter) || FILTERS[0]).d;
  const e = { ...p, fade: f.fade || 0, mono: !!f.mono };
  for (const k of Object.keys(f)) if (typeof f[k] === 'number' && k !== 'fade') e[k] = (e[k] || 0) + f[k];
  return e;
}

export function isIdentity(p, autoOn) {
  if (autoOn) return false;
  for (const k of Object.keys(DEFAULTS)) {
    if (['rotate', 'flip', 'aspect'].includes(k)) continue;
    if (p[k] !== DEFAULTS[k]) return false;
  }
  return true;
}

// ---------- auto enhance ----------

// Looks at the picture once and returns per-channel levels plus suggested slider moves.
export function analyze(img) {
  const { data } = img;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const lumHist = new Uint32Array(256);
  const step = Math.max(1, Math.floor(data.length / 4 / 250000)) * 4;
  let n = 0;
  for (let i = 0; i < data.length; i += step) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    hist[0][r]++; hist[1][g]++; hist[2][b]++;
    lumHist[(0.2126 * r + 0.7152 * g + 0.0722 * b) | 0]++;
    n++;
  }
  const pct = (h, q) => {
    const target = n * q;
    let acc = 0;
    for (let i = 0; i < 256; i++) { acc += h[i]; if (acc >= target) return i; }
    return 255;
  };
  const lows = hist.map((h) => pct(h, 0.004));
  const highs = hist.map((h) => pct(h, 0.996));
  const lowAll = Math.min(...lows), highAll = Math.max(...highs);
  const luts = [0, 1, 2].map((c) => {
    // Blend each channel's own range with the shared one: corrects color casts
    // without bleaching a sunset into grey.
    let lo = lowAll + (lows[c] - lowAll) * 0.6;
    let hi = highAll + (highs[c] - highAll) * 0.6;
    if (hi - lo < 40) { lo = 0; hi = 255; }
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) lut[i] = clamp01((i - lo) / (hi - lo)) * 255;
    return lut;
  });
  // Bring the overall brightness toward a pleasant middle.
  let sum = 0, cnt = 0;
  for (let i = 0; i < 256; i++) {
    const v = (luts[0][i] * 0.2126 + luts[1][i] * 0.7152 + luts[2][i] * 0.0722) / 255;
    sum += v * lumHist[i]; cnt += lumHist[i];
  }
  const mean = cnt ? sum / cnt : 0.5;
  let gamma = mean > 0.02 && mean < 0.98 ? Math.log(0.47) / Math.log(mean) : 1;
  gamma = Math.min(1.35, Math.max(0.72, gamma));
  for (const lut of luts) for (let i = 0; i < 256; i++) lut[i] = Math.pow(lut[i] / 255, gamma) * 255;

  const darkShare = lumHist.slice(0, 50).reduce((a, b) => a + b, 0) / n;
  const brightShare = lumHist.slice(235).reduce((a, b) => a + b, 0) / n;
  return {
    luts,
    suggest: {
      shadows: darkShare > 0.25 ? 22 : darkShare > 0.12 ? 12 : 0,
      highlights: brightShare > 0.08 ? -18 : 0,
      vibrance: 16,
      clarity: 8,
      sharpen: 22,
      denoise: mean < 0.3 ? 20 : 0,
    },
  };
}

// ---------- tone ----------

function buildLuts(e, auto) {
  const luts = [new Uint8ClampedArray(256), new Uint8ClampedArray(256), new Uint8ClampedArray(256)];
  const w = e.warmth / 100, t = e.tint / 100;
  const wb = [1 + 0.14 * w + 0.05 * t, 1 - 0.1 * t, 1 - 0.14 * w + 0.05 * t];
  const exp = Math.pow(2, (e.exposure / 100) * 1.5);
  const s = e.shadows / 100, hl = e.highlights / 100;
  const b = e.brightness / 100, k = e.contrast / 100;
  const gamma = b >= 0 ? 1 / (1 + b * 0.8) : 1 - b * 0.8;
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < 256; i++) {
      let v = (auto ? auto.luts[c][i] : i) / 255;
      v *= wb[c] * exp;
      v = clamp01(v);
      v += s * 0.5 * 4 * v * (1 - v) * (1 - v);
      v += hl * 0.5 * 4 * v * v * (1 - v);
      v = Math.pow(clamp01(v), gamma);
      if (k >= 0) {
        const sc = v < 0.5 ? 2 * v * v : 1 - 2 * (1 - v) * (1 - v);
        v += k * (sc - v);
      } else {
        v = 0.5 + (v - 0.5) * (1 + k * 0.7);
      }
      if (e.fade) v = e.fade * 0.12 + v * (1 - e.fade * 0.16);
      luts[c][i] = clamp01(v) * 255;
    }
  }
  return luts;
}

// ---------- blur (separable running box, O(pixels)) ----------

export function boxBlur(src, w, h, r) {
  const tmp = new Uint8ClampedArray(w * h * 3); // 1 byte per channel keeps a 12 MP photo inside iPhone memory
  const out = new Uint8ClampedArray(w * h * 4);
  const d = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[(row + Math.min(w - 1, Math.max(0, i))) * 4 + c];
      for (let x = 0; x < w; x++) {
        tmp[(row + x) * 3 + c] = sum / d;
        sum += src[(row + Math.min(w - 1, x + r + 1)) * 4 + c] - src[(row + Math.max(0, x - r)) * 4 + c];
      }
    }
  }
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += tmp[(Math.min(h - 1, Math.max(0, i)) * w + x) * 3 + c];
      for (let y = 0; y < h; y++) {
        out[(y * w + x) * 4 + c] = sum / d;
        sum += tmp[(Math.min(h - 1, y + r + 1) * w + x) * 3 + c] - tmp[(Math.max(0, y - r) * w + x) * 3 + c];
      }
    }
  }
  return out;
}

// ---------- render ----------

export function render(src, params, auto) {
  const e = effective(params);
  const { width: w, height: h } = src;
  const sd = src.data;
  const out = new ImageData(w, h);
  const od = out.data;
  const [lr, lg, lb] = buildLuts(e, auto);
  const sat = e.saturation / 100, vib = e.vibrance / 100;
  const vig = Math.max(0, e.vignette) / 100;
  const cx = w / 2, cy = h / 2, maxD = Math.hypot(cx, cy);
  const colorWork = sat !== 0 || vib !== 0 || e.mono;

  for (let y = 0; y < h; y++) {
    const dy = (y - cy) * (y - cy);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = lr[sd[i]], g = lg[sd[i + 1]], b = lb[sd[i + 2]];
      if (colorWork) {
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (e.mono) {
          r = g = b = lum;
        } else {
          const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
          const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
          const cur = (mx - mn) / 255;
          const f = 1 + sat + (vib > 0 ? vib * (1 - cur) * 1.3 : vib);
          r = lum + (r - lum) * f; g = lum + (g - lum) * f; b = lum + (b - lum) * f;
        }
      }
      if (vig > 0) {
        const d = Math.sqrt((x - cx) * (x - cx) + dy) / maxD;
        const t = d < 0.4 ? 0 : (d - 0.4) / 0.6;
        const m = 1 - vig * 0.65 * t * t * (3 - 2 * t);
        r *= m; g *= m; b *= m;
      }
      od[i] = r; od[i + 1] = g; od[i + 2] = b; od[i + 3] = sd[i + 3];
    }
  }

  // Detail. Radii follow the picture size so the preview and the saved photo match.
  const scale = Math.max(w, h) / 1200;
  if (e.denoise > 0) {
    const r = Math.max(1, Math.round(1.5 * scale));
    const bl = boxBlur(od, w, h, r);
    const strength = Math.min(1, e.denoise / 100);
    const sigma2 = 2 * 14 * 14;
    for (let i = 0; i < od.length; i += 4) {
      const diff = (Math.abs(od[i] - bl[i]) + Math.abs(od[i + 1] - bl[i + 1]) + Math.abs(od[i + 2] - bl[i + 2])) / 3;
      const wgt = strength * Math.exp(-(diff * diff) / sigma2); // smooth flat areas, keep edges
      od[i] += (bl[i] - od[i]) * wgt; od[i + 1] += (bl[i + 1] - od[i + 1]) * wgt; od[i + 2] += (bl[i + 2] - od[i + 2]) * wgt;
    }
  }
  if (e.clarity) {
    const r = Math.max(2, Math.round(Math.min(w, h) / 60));
    const bl = boxBlur(od, w, h, r);
    const a = (e.clarity / 100) * 0.7;
    for (let i = 0; i < od.length; i += 4) {
      const lum = (0.2126 * od[i] + 0.7152 * od[i + 1] + 0.0722 * od[i + 2]) / 255;
      const mid = 1 - Math.pow(Math.abs(2 * lum - 1), 2);
      const k = a * mid;
      od[i] += (od[i] - bl[i]) * k; od[i + 1] += (od[i + 1] - bl[i + 1]) * k; od[i + 2] += (od[i + 2] - bl[i + 2]) * k;
    }
  }
  if (e.sharpen > 0) {
    const r = Math.max(1, Math.round(scale));
    const bl = boxBlur(od, w, h, r);
    const a = (e.sharpen / 100) * 1.6;
    for (let i = 0; i < od.length; i += 4) {
      od[i] += (od[i] - bl[i]) * a; od[i + 1] += (od[i + 1] - bl[i + 1]) * a; od[i + 2] += (od[i + 2] - bl[i + 2]) * a;
    }
  }
  return out;
}

// ---------- geometry (rotate, flip, crop to an aspect) ----------

export function geometry(source, sw, sh, p, maxSide) {
  const rot = ((p.rotate % 360) + 360) % 360;
  const rw = rot % 180 ? sh : sw, rh = rot % 180 ? sw : sh;
  let cw = rw, ch = rh;
  if (p.aspect) {
    if (rw / rh > p.aspect) { cw = rh * p.aspect; ch = rh; } else { cw = rw; ch = rw / p.aspect; }
  }
  const s = Math.min(1, maxSide / Math.max(cw, ch));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cw * s));
  canvas.height = Math.max(1, Math.round(ch * s));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (p.flip) ctx.scale(-1, 1);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(source, (-sw * s) / 2, (-sh * s) / 2, sw * s, sh * s);
  return canvas;
}
