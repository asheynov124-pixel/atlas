// Random management, new every day. The floor.
function createBot(info) { let r = info.seed | 0; const R = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 2147483648 - 1; }; return { act() { const v = []; for (let i = 0; i < 16; i++) v.push(R()); return v; } }; }
