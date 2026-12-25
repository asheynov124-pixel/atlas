// Random but legal-ish orders. The floor of the league.
function createBot(info) { let r = info.seed | 0; const R = (n) => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return Math.floor((r >>> 0) / 4294967296 * n); };
  return { act(o) { return [R(9), R(64), R(5), R(40)]; } }; }
