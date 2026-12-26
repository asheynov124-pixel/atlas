// The studio's scripted reader.
function createBot() { return { act(o) { const d = o[160], v = new Array(16).fill(0); v[1] = 0.2; v[9] = d < 0.35 ? 0.6 : -0.1; v[10] = -1; v[11] = d < 0.3 ? 0.1 : -0.6; v[12] = 0.3; v[13] = 0.3; v[14] = 1; v[15] = 0.6; return v; } }; }
