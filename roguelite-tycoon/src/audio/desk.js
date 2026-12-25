// The mixing desk: buses, one shared hall, ducking, the limiter, and the only two functions that ever start a sound.
import { clamp } from './theory.js';
import { impulse } from './bank.js';

const BUS = { // [pan, send to the hall, level]. Levels here are the mix; score.js only fades players in and out.
  drone: [-0.12, 0.3, 0.5], gut: [-0.24, 0.22, 1.1], bass: [0, 0.05, 0.5], drum: [0.06, 0.16, 0.72], boom: [0, 0.22, 0.46], foot: [0, 0.14, 0.6], snap: [0, 0.22, 0.85],
  strings: [0, 0.4, 1], bowed: [0.2, 0.42, 1], box: [0.32, 0.4, 0.6], choir: [0, 0.55, 1.2], conch: [-0.18, 0.5, 0.8], whistle: [0.1, 0.55, 0.6], rival: [0.55, 0.3, 0.8], glass: [-0.05, 0.5, 0.55],
};

export function createDesk(ctx, bank, solo = null) { // solo: hear one bus alone (the render tool uses it)
  const G = (v, ...to) => { const g = ctx.createGain(); g.gain.value = v; for (const n of to) g.connect(n); return g; };
  const F = (type, f, q, gain) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q) b.Q.value = q; if (gain) b.gain.value = gain; return b; };

  // Last in line: rumble filter, limiter, then a curve that cannot exceed 0.97 whatever reaches it.
  const clip = ctx.createWaveShaper(), N = 2049, curve = new Float32Array(N);
  for (let i = 0; i < N; i++) { const x = (i / (N - 1)) * 2 - 1, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27)); }
  clip.curve = curve; clip.connect(ctx.destination);
  const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -9; lim.knee.value = 5; lim.ratio.value = 14; lim.attack.value = 0.002; lim.release.value = 0.16;
  lim.connect(G(0.74, clip)); // the browser's compressor adds its own make-up gain; this takes it back off
  const rumble = F('highpass', 32, 0.7); rumble.connect(lim);
  const big = G(1, rumble), all = G(1, rumble); // "big" is the one door that stays open when everything else falls silent

  const hall = ctx.createConvolver(); hall.normalize = false;
  function openHall() { // the room is worked out with the instruments; only an unusual sample rate is worked out here
    if (hall.buffer) return; const sr = ctx.sampleRate, made = bank['ir.' + sr], ir = made ? made[0].ch : sr === 48000 || sr === 44100 ? null : impulse(sr); if (!ir) return;
    const b = ctx.createBuffer(2, ir[0].length, sr); b.copyToChannel(ir[0], 0); b.copyToChannel(ir[1], 1); hall.buffer = b;
  }
  openHall();
  hall.connect(G(0.85, all));
  const mVol = G(1, all), mWet = G(1, hall), sVol = G(1, all), sWet = G(1, hall), bVol = G(1, big), bWet = G(1, hall);
  const duck = G(1, mVol), duckW = G(1, mWet), dip = F('peaking', 3100, 0.8, -1.5), sheen = F('highshelf', 5500, 0, 4), shade = F('lowpass', 16000, 0.5), warm = F('peaking', 260, 0.8, -2);
  shade.connect(warm); warm.connect(dip); dip.connect(sheen); sheen.connect(duck);
  // A busy thumb is pressed down gently, so ten sounds at once are not ten times as loud. (The browser adds make-up gain; the G after it takes it off.)
  const ease = ctx.createDynamicsCompressor(); ease.threshold.value = -26; ease.knee.value = 12; ease.ratio.value = 3; ease.attack.value = 0.012; ease.release.value = 0.22; ease.connect(G(0.36, sVol));
  const sfx = G(0.62, ease), sfxSend = G(0.5, sWet), bigIn = G(0.95, bVol), bigSend = G(1, bWet), musicIn = G(1, shade), music = G(1, musicIn), musicSend = G(1, duckW);
  const pan = p => { if (!ctx.createStereoPanner) return G(1); const n = ctx.createStereoPanner(); n.pan.value = p; return n; };
  const bus = {};
  for (const k in BUS) { const [p, send, lv] = BUS[k], out = pan(p), fade = G(0, out); out.connect(G(lv, music)); out.connect(G(lv * send, musicSend)); bus[k] = { in: fade, v: 0 }; }

  // Air: wind and sea from one loop, always there, so there is never dead silence behind a rest.
  const air = {};
  const amb = G(solo && solo !== 'air' ? 0 : 0.45, mVol);
  function startAir() {
    const b = buffer('sea'); if (!b || air.on) return; air.on = true; const t = ctx.currentTime;
    const mk = (type, f, q, rate, v) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; const fl = F(type, f, q), g = G(0, amb); s.connect(fl); fl.connect(g); s.start(t, rate * 2); return { fl, g, v }; };
    air.wind = mk('bandpass', 520, 0.9, 1.25, 0); air.sea = mk('lowpass', 260, 0.5, 0.7, 0); air.surf = mk('bandpass', 1500, 0.4, 0.9, 0);
    const m = buffer('murmur'); if (m) startMurmur(m);
  }
  function startMurmur(m) { if (air.people) return; const g = G(0, amb); g.connect(G(0.3 * amb.gain.value, mWet)); for (const [r, p, o] of [[1, -0.45, 0], [0.86, 0.5, 2]]) { const s = ctx.createBufferSource(), q = pan(p); s.buffer = m; s.loop = true; s.playbackRate.value = r; s.connect(q); q.connect(g); s.start(ctx.currentTime, o); } air.people = { g }; }

  // Buffers: made in the workshop, wrapped the first time they are needed.
  const wrapped = new Map();
  function wrap(s) { let b = wrapped.get(s); if (!b) { b = ctx.createBuffer(s.ch.length, s.ch[0].length, s.sr); s.ch.forEach((c, i) => b.copyToChannel(c, i)); wrapped.set(s, b); } return b; }
  const buffer = (name, v = 0) => { const a = bank[name]; return a && a.length ? wrap(a[v % a.length]) : null; };
  function zone(name, midi) { const a = bank[name]; if (!a) return null; let best = null, d = 1e9; for (const s of a) { const e = Math.abs(s.root - midi) + (s.root < midi - 7 ? 2 : 0); if (e < d) { d = e; best = s; } } return best; }

  // Voices are counted by the clock, not by callbacks, so the cap holds even when the main thread is late.
  const live = { music: [], sfx: [] }, CAP = { music: 48, sfx: 26 };
  const peak = { music: 0, sfx: 0 };
  function room(kind, prio, t) { // how many are sounding at the moment this one would start
    const at = Math.max(t, ctx.currentTime), a = live[kind]; let j = 0, n = 0; for (let i = 0; i < a.length; i++) if (a[i][1] > ctx.currentTime) { if (a[i][0] <= at && a[i][1] > at) n++; a[j++] = a[i]; } a.length = j;
    if (n > peak[kind]) peak[kind] = n; return n < CAP[kind] * (prio ? 1.3 : 1);
  }

  /** A pitched note from the bank. Struck things ring; bowed, blown and sung things are held for dur. */
  function note(inst, midi, t, vel, { to, dur = 0.5, attack = 0.03, release = 0.12, cents = 0, send = 0, kind = 'music', prio = 0, slide = 0, damp = 0 } = {}) {
    const s = zone(inst, midi); if (!s || vel <= 0.002 || !room(kind, prio, t)) return null;
    t = Math.max(t, ctx.currentTime); const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = wrap(s);
    const rate = Math.pow(2, (midi - s.root + cents / 100) / 12); src.playbackRate.setValueAtTime(rate * (slide ? Math.pow(2, slide / 12) : 1), t); if (slide) src.playbackRate.setTargetAtTime(rate, t, 0.05);
    src.connect(g); g.connect(to || sfx); if (send) g.connect(G(send, kind === 'music' ? musicSend : sfxSend)); let end;
    if (s.loop) { src.loop = true; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + attack); g.gain.setTargetAtTime(vel * 0.82, t + attack, 0.5); const off = Math.max(t + attack + 0.01, t + dur); g.gain.setTargetAtTime(0, off, release); end = off + release * 6; src.start(t, (midi * 0.37 + t * 0.71) % (src.buffer.duration * 0.9)); src.stop(end); }
    else { g.gain.setValueAtTime(vel, t); end = t + src.buffer.duration / rate; if (damp) { g.gain.setTargetAtTime(0, t + damp, 0.05); end = Math.min(end, t + damp + 0.35); } src.start(t); src.stop(end); }
    live[kind].push([t, end]); return { src, g, end };
  }
  /** An unpitched thing from the bank. */
  function hit(name, t, vel, { to, v = 0, rate = 1, pan: p = 0, send = 0, kind = 'sfx', prio = 0, lp = 0, hp = 0, dur = 0, attack = 0 } = {}) {
    const b = buffer(name, v); if (!b || vel <= 0.002 || !room(kind, prio, t)) return null;
    t = Math.max(t, ctx.currentTime); const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = b; src.playbackRate.value = rate; let tail = src;
    if (lp) { const f = F('lowpass', lp, 0.6); tail.connect(f); tail = f; } if (hp) { const f = F('highpass', hp, 0.6); tail.connect(f); tail = f; }
    if (p) { const q = pan(clamp(p, -1, 1)); tail.connect(q); tail = q; } tail.connect(g); g.connect(to || (kind === 'music' ? music : sfx)); if (send) g.connect(G(send, kind === 'music' ? musicSend : to === bigIn ? bigSend : sfxSend));
    let end = t + b.duration / rate; if (attack) { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + attack); } else g.gain.setValueAtTime(vel, t);
    if (bank[name][0].loop) { src.loop = true; end = t + (dur || 1); } if (dur) { g.gain.setTargetAtTime(0, Math.max(t + attack, t + dur * 0.55), dur * 0.16); end = Math.min(end, t + dur * 1.5); if (src.loop) end = t + dur * 1.5; }
    src.start(t, src.loop ? (t * 0.77) % b.duration : 0); src.stop(end); live[kind].push([t, end]); return { src, g, end };
  }

  let duckUntil = 0, trimmed = 1;
  return {
    ctx, bus, air, openHall, startAir, startMurmur, note, hit, buffer, sfx, sfxSend, bigIn, bigSend, music, musicSend, shade, G, F, pan,
    get voices() { return peak.music + peak.sfx; },
    player(k, v, tau = 0.7) { const b = bus[k]; if (solo && solo !== k) v = 0; if (!b || Math.abs(b.v - v) < 0.01 && !(v === 0 && b.v > 0)) return; b.v = v; b.in.gain.setTargetAtTime(v, ctx.currentTime, tau); },
    volumes(m, s, now = false) { const t = ctx.currentTime, set = (n, v) => (now ? n.gain.setValueAtTime(v, t) : n.gain.setTargetAtTime(v, t, 0.05)); for (const n of [mVol, mWet]) set(n, m); for (const n of [sVol, sWet, bVol, bWet]) set(n, s); },
    /** More players, not more noise: a full band is turned down a little as a whole. */
    trim(v) { if (Math.abs(v - trimmed) > 0.01) { trimmed = v; warm.gain.value = -2 - 5 * (1 - v); musicIn.gain.setTargetAtTime(v, ctx.currentTime, 1); } },
    /** The band steps back for a moment so the thing that matters is heard. */
    duck(depth, hold, back = 0.35, t = ctx.currentTime) { if (t + hold < duckUntil && depth > 0.5) return; duckUntil = t + hold; for (const g of [duck.gain, duckW.gain]) { g.cancelScheduledValues(t); g.setTargetAtTime(depth, t, 0.025); g.setTargetAtTime(1, t + hold, back); } },
    /** A beat of complete silence. Only bigIn is heard through it. */
    silence(sec, t = ctx.currentTime) { const g = all.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t, 0.004); g.setTargetAtTime(1, t + sec, 0.03); },
    shadeTo(f, tau = 0.5, t = ctx.currentTime) { shade.frequency.cancelScheduledValues(t); shade.frequency.setTargetAtTime(f, t, tau); },
  };
}
