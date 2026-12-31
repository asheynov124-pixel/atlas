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

// ---------- magic eraser: multi-scale PatchMatch completion (runs on this phone) ----------
//
// Fills the hole pixels of an RGBA image from matching texture elsewhere in the same picture
// (Wexler-style completion: find the closest known patch for every patch touching the hole,
// then rebuild each hole pixel from the patches that cover it; coarse to fine).

const PR = 3;                 // patch radius: 7x7 patches
const PATCH = (2 * PR + 1) ** 2;

function downLevel(img, mask, w, h) {
  const w2 = Math.max(1, w >> 1), h2 = Math.max(1, h >> 1);
  const o = new Float32Array(w2 * h2 * 3);
  const m = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) {
    for (let x = 0; x < w2; x++) {
      let r = 0, g = 0, b = 0, n = 0, hole = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(w - 1, 2 * x + dx), sy = Math.min(h - 1, 2 * y + dy);
          const i = sy * w + sx;
          if (mask[i]) { hole = 1; continue; }
          r += img[i * 3]; g += img[i * 3 + 1]; b += img[i * 3 + 2]; n++;
        }
      }
      const j = y * w2 + x;
      m[j] = hole;
      if (n) { o[j * 3] = r / n; o[j * 3 + 1] = g / n; o[j * 3 + 2] = b / n; }
    }
  }
  return { img: o, mask: m, w: w2, h: h2 };
}

// First guess for the hole: each pixel blends the nearest real pixel in each of the four
// directions, nearer ones counting much more. Lines that cross the hole (horizons, walls)
// carry straight through instead of bulging in from one side.
function roughFill(img, mask, w, h) {
  const out = new Float32Array(img);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      let r = 0, g = 0, b = 0, ws = 0;
      const take = (j, d) => { const k = 1 / (d * d); r += img[j * 3] * k; g += img[j * 3 + 1] * k; b += img[j * 3 + 2] * k; ws += k; };
      for (let d = 1; x - d >= 0; d++) if (!mask[i - d]) { take(i - d, d); break; }
      for (let d = 1; x + d < w; d++) if (!mask[i + d]) { take(i + d, d); break; }
      for (let d = 1; y - d >= 0; d++) if (!mask[i - d * w]) { take(i - d * w, d); break; }
      for (let d = 1; y + d < h; d++) if (!mask[i + d * w]) { take(i + d * w, d); break; }
      if (ws) { out[i * 3] = r / ws; out[i * 3 + 1] = g / ws; out[i * 3 + 2] = b / ws; }
    }
  }
  img.set(out);
}

function completeLevel(L, nnfIn, iterations, rnd) {
  const { img, mask, w, h } = L;
  // A source patch must lie wholly in known pixels and inside the picture.
  const holeSum = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += mask[y * w + x];
      holeSum[(y + 1) * (w + 1) + x + 1] = holeSum[y * (w + 1) + x + 1] + row;
    }
  }
  const boxHoles = (x0, y0, x1, y1) => holeSum[(y1 + 1) * (w + 1) + x1 + 1] - holeSum[y0 * (w + 1) + x1 + 1] - holeSum[(y1 + 1) * (w + 1) + x0] + holeSum[y0 * (w + 1) + x0];
  const valid = new Uint8Array(w * h);
  const sources = [];
  for (let y = PR; y < h - PR; y++) {
    for (let x = PR; x < w - PR; x++) {
      if (boxHoles(x - PR, y - PR, x + PR, y + PR) === 0) { valid[y * w + x] = 1; sources.push(y * w + x); }
    }
  }
  // Targets: patch centres whose patch touches the hole.
  const targets = [];
  for (let y = PR; y < h - PR; y++) {
    for (let x = PR; x < w - PR; x++) {
      if (boxHoles(x - PR, y - PR, x + PR, y + PR) > 0) targets.push(y * w + x);
    }
  }
  if (!sources.length || !targets.length) return null;
  const nnf = new Int32Array(w * h).fill(-1);
  const cost = new Float32Array(w * h);
  // Real pixels count fully; pixels still being guessed count less, so the true surroundings lead.
  const trust = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) trust[i] = mask[i] ? 0.3 : 1;
  const dist = (t, s, best) => {
    let d = 0;
    const tx = t % w, ty = (t / w) | 0, sx = s % w, sy = (s / w) | 0;
    for (let dy = -PR; dy <= PR; dy++) {
      let tp = (ty + dy) * w + tx - PR;
      let ti = tp * 3, si = ((sy + dy) * w + sx - PR) * 3;
      for (let dx = -PR; dx <= PR; dx++) {
        const a = img[ti] - img[si], b = img[ti + 1] - img[si + 1], c = img[ti + 2] - img[si + 2];
        d += (a * a + b * b + c * c) * trust[tp];
        ti += 3; si += 3; tp++;
      }
      if (d >= best) return d;
    }
    return d;
  };
  for (const t of targets) {
    let s = nnfIn ? nnfIn[t] : -1;
    if (s < 0 || !valid[s]) s = sources[(rnd() * sources.length) | 0];
    nnf[t] = s;
    cost[t] = dist(t, s, Infinity);
  }
  const maxR = Math.max(w, h);
  for (let it = 0; it < iterations; it++) {
    // PatchMatch: a few passes of propagation and random search.
    for (let pass = 0; pass < 2; pass++) {
      const fwd = pass % 2 === 0;
      const step = fwd ? 1 : -1;
      for (let k = fwd ? 0 : targets.length - 1; fwd ? k < targets.length : k >= 0; k += step) {
        const t = targets[k];
        const tx = t % w;
        let best = cost[t], bs = nnf[t];
        const tryS = (s) => {
          if (s < 0 || s >= w * h || !valid[s] || s === bs) return;
          const d = dist(t, s, best);
          if (d < best) { best = d; bs = s; }
        };
        // propagate from the neighbour already visited in this pass
        const nx = t - step, ny = t - step * w;
        if (tx - step >= 0 && tx - step < w && nnf[nx] >= 0) { const s = nnf[nx] + step; if ((s % w) === ((nnf[nx] % w) + step)) tryS(s); }
        if (ny >= 0 && ny < w * h && nnf[ny] >= 0) tryS(nnf[ny] + step * w);
        // random search around the current best, shrinking
        for (let r = maxR; r >= 1; r >>= 1) {
          const bx = bs % w, by = (bs / w) | 0;
          const sx = Math.round(bx + (rnd() * 2 - 1) * r), sy = Math.round(by + (rnd() * 2 - 1) * r);
          if (sx >= 0 && sy >= 0 && sx < w && sy < h) tryS(sy * w + sx);
        }
        // and a fully random jump now and then, so texture from anywhere can win
        tryS(sources[(rnd() * sources.length) | 0]);
        nnf[t] = bs; cost[t] = best;
      }
    }
    // Vote: rebuild each hole pixel from every chosen patch that covers it, trusting close matches more.
    const acc = new Float32Array(w * h * 4);
    let sigma = 0;
    for (const t of targets) sigma += cost[t];
    sigma = Math.max(1, (sigma / targets.length) / PATCH);
    for (const t of targets) {
      const s = nnf[t];
      const wgt = Math.exp(-(cost[t] / PATCH) / (2 * sigma));
      const tx = t % w, ty = (t / w) | 0, sx = s % w, sy = (s / w) | 0;
      for (let dy = -PR; dy <= PR; dy++) {
        for (let dx = -PR; dx <= PR; dx++) {
          const q = (ty + dy) * w + tx + dx;
          if (!mask[q]) continue;
          const p = ((sy + dy) * w + sx + dx) * 3;
          acc[q * 4] += img[p] * wgt; acc[q * 4 + 1] += img[p + 1] * wgt; acc[q * 4 + 2] += img[p + 2] * wgt; acc[q * 4 + 3] += wgt;
        }
      }
    }
    for (let q = 0; q < w * h; q++) {
      if (!mask[q] || acc[q * 4 + 3] === 0) continue;
      const k = acc[q * 4 + 3];
      img[q * 3] = acc[q * 4] / k; img[q * 3 + 1] = acc[q * 4 + 1] / k; img[q * 3 + 2] = acc[q * 4 + 2] / k;
    }
    for (const t of targets) cost[t] = dist(t, nnf[t], Infinity);
  }
  return nnf;
}

// rgba: Uint8ClampedArray (modified in place), mask: Uint8Array (1 = erase). onStep(fraction) may return a promise.
export async function inpaint(rgba, w, h, mask, onStep) {
  let seed = 1234567;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x80000000; }; // always below 1, so an index never runs past the end
  const img = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { img[i * 3] = rgba[i * 4]; img[i * 3 + 1] = rgba[i * 4 + 1]; img[i * 3 + 2] = rgba[i * 4 + 2]; }
  const levels = [{ img, mask, w, h }];
  while (levels.length < 6) {
    const L = levels[levels.length - 1];
    // Too coarse and the layout blurs together (sky meets grass early, texture creeps in): stop at ~96 px.
    if (Math.min(L.w, L.h) / 2 < 96) break;
    levels.push(downLevel(L.img, L.mask, L.w, L.h));
  }
  const top = levels[levels.length - 1];
  roughFill(top.img, top.mask, top.w, top.h);
  let nnf = null;
  for (let li = levels.length - 1; li >= 0; li--) {
    const L = levels[li];
    if (nnf && li < levels.length - 1) {
      // carry the coarser match up one level, then let it guide this level's first fill
      const C = levels[li + 1];
      const up = new Int32Array(L.w * L.h).fill(-1);
      for (let y = 0; y < L.h; y++) {
        for (let x = 0; x < L.w; x++) {
          const cx = Math.min(C.w - 1, x >> 1), cy = Math.min(C.h - 1, y >> 1);
          const s = nnf[cy * C.w + cx];
          if (s < 0) continue;
          const sx = Math.min(L.w - 1 - PR, Math.max(PR, (s % C.w) * 2 + (x & 1)));
          const sy = Math.min(L.h - 1 - PR, Math.max(PR, ((s / C.w) | 0) * 2 + (y & 1)));
          up[y * L.w + x] = sy * L.w + sx;
        }
      }
      // first estimate of the hole from the coarser level's colours
      for (let y = 0; y < L.h; y++) {
        for (let x = 0; x < L.w; x++) {
          const i = y * L.w + x;
          if (!L.mask[i]) continue;
          const j = Math.min(C.h - 1, y >> 1) * C.w + Math.min(C.w - 1, x >> 1);
          L.img[i * 3] = C.img[j * 3]; L.img[i * 3 + 1] = C.img[j * 3 + 1]; L.img[i * 3 + 2] = C.img[j * 3 + 2];
        }
      }
      nnf = up;
    }
    const iters = li === 0 ? 4 : li === levels.length - 1 ? 8 : 5;
    const out = completeLevel(L, nnf, iters, rnd);
    if (out) nnf = out;
    if (onStep) await onStep((levels.length - li) / levels.length);
  }
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue;
    rgba[i * 4] = img[i * 3]; rgba[i * 4 + 1] = img[i * 3 + 1]; rgba[i * 4 + 2] = img[i * 3 + 2];
  }
}

// ---------- focus (portrait-style background blur) ----------

// keep: Float32Array 0..1 per pixel (1 = stays sharp). radius in pixels.
export function focusBlur(src, keep, radius) {
  const { width: w, height: h } = src;
  const r = Math.max(1, Math.round(radius / 2));
  // three box passes approximate a smooth lens blur
  let bl = boxBlur(src.data, w, h, r);
  bl = boxBlur(bl, w, h, r);
  bl = boxBlur(bl, w, h, r);
  const out = new ImageData(w, h);
  const o = out.data, s = src.data;
  for (let i = 0, p = 0; p < w * h; p++, i += 4) {
    const k = keep[p];
    o[i] = s[i] * k + bl[i] * (1 - k);
    o[i + 1] = s[i + 1] * k + bl[i + 1] * (1 - k);
    o[i + 2] = s[i + 2] * k + bl[i + 2] * (1 - k);
    o[i + 3] = s[i + 3];
  }
  return out;
}

export function radialKeep(w, h, cx, cy, size) {
  const keep = new Float32Array(w * h);
  const m = Math.min(w, h);
  const inner = (size / 100) * 0.55 * m;
  const feather = Math.max(1, inner * 0.7);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - cx * w, (y - cy * h) * 0.85);
      const t = Math.min(1, Math.max(0, (d - inner) / feather));
      keep[y * w + x] = 1 - t * t * (3 - 2 * t);
    }
  }
  return keep;
}
