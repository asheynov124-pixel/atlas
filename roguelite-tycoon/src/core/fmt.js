// Money words. Past a trillion the market counts in its own way.
export const WORDS = [
  [1e60, 'Everythings', 'Ev'], [1e57, 'Nobodies', 'No'], [1e54, 'Always', 'Al'], [1e51, 'Nevers', 'Nv'],
  [1e48, 'Dawns', 'Da'], [1e45, 'Hushes', 'Hu'], [1e42, 'Ghosts', 'Gh'], [1e39, 'Salts', 'Sa'],
  [1e36, 'Bells', 'Be'], [1e33, 'Whales', 'Wh'], [1e30, 'Deeps', 'De'], [1e27, 'Nights', 'Ni'],
  [1e24, 'Moons', 'Mo'], [1e21, 'Winters', 'Wi'], [1e18, 'Tides', 'Td'], [1e15, 'Fathoms', 'Fa'],
  [1e12, 'trillion', 'T'], [1e9, 'billion', 'B'], [1e6, 'million', 'M'],
];
const three = v => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
export function fmt(n, { plain = false, short = false } = {}) {
  if (n == null || Number.isNaN(n)) return '0';
  if (n < 0) return '-' + fmt(-n, { plain, short });
  if (!Number.isFinite(n)) return 'all of it';
  if (n < 1e6 && !(short && n >= 1e5)) {
    const r = n < 10 && n % 1 ? Math.floor(n * 10) / 10 : Math.floor(n);
    return String(r).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  if (plain) return n.toExponential(2).replace('e+', 'e');
  if (n < 1e6) return Math.floor(n / 1000) + 'k';
  for (let i = 0; i < WORDS.length; i++) {
    const [v, long, sh] = WORDS[i];
    if (n >= v) {
      const q = n / v;
      if (q >= 1e6) return q.toExponential(2).replace('e+', 'e') + ' ' + (short ? sh : long);
      const t = q >= 1000 ? Math.floor(q).toLocaleString('en-US') : three(Math.floor(q * 100) / 100);
      return t + ' ' + (short ? sh : long);
    }
  }
  return String(n);
}
export const digitsOf = n => (n < 1 ? 1 : Math.floor(Math.log10(n) + 1e-9) + 1);
