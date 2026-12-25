// Greedy: always takes the single purchase with the quickest payback today.
function createBot() { const BASE = [0, 40, 55, 70, 160], cost = (t, l) => Math.floor(BASE[t] * l * (0.7 + 0.3 * l)); const D = (a, b) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
  return { act(o) { const cash = o[2]; let best = [0, 0, 0, 0], bs = 0; if (o[1] < 15) return best;
    for (let l = 0; l < 64; l++) { const k = 20 + l * 8;
      if (o[k] === 1 && o[k + 2] < 5) { const c = cost(o[k + 1], o[k + 2] + 1); if (c <= cash) { const v = o[k + 7] / o[k + 2] / c; if (v > bs) { bs = v; best = [2, l, 0, 0]; } } }
      if (o[k] === 0 && !o[k + 5]) for (let t = 1; t < 4; t++) { const c = o[k + 4] * (1 + 0.07 * o[11]) + cost(t, 1); if (c > cash) continue; let v = 0;
        if (t === 1) for (let m = 0; m < 64; m++) { const d = D(m, l); if (d <= 2) { const q = 20 + m * 8; v += (o[q + 3] + (o[q + 1] === 2 ? 38 * o[q + 2] : 0)) * 0.0425 / (1 + d) * (o[q + 1] === 1 ? 0.6 : 1); } }
        if (t === 2) v = (o[k + 3] + 38) * 0.05 + 1; if (t === 3) v = o[18] < 0 ? 6 : 1; v /= c; if (v > bs) { bs = v; best = [1, l, t, 0]; } } }
    return best; } }; }
