// Draws the app icons (public/icon-180.png, icon-192.png, icon-512.png) from the
// same geometry as public/icon.svg. Runs before every build, so the PNGs never have
// to be copied around as binaries. Node built-ins only.
//
//   node scripts/icons.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SIZES = [180, 192, 512];
const SS = 4; // supersamples per axis

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const BG = hex('#101113');
const INK = hex('#efece6');
const DOT = hex('#f0553c');

// An SVG "a" arc with rx = ry, rotation 0, large-arc 0, sweep 0, from (x, y1) to (x, y2):
// the center lies to the right of the chord, so the stroke bulges left like a sound wave.
function arc(x, y1, y2, r, opacity) {
  const half = (y2 - y1) / 2;
  const cx = x + Math.sqrt(r * r - half * half);
  const cy = (y1 + y2) / 2;
  const reach = Math.atan2(y1 - cy, x - cx); // about -135 degrees
  return { cx, cy, r, lo: Math.PI - Math.abs(reach), ends: [[x, y1], [x, y2]], opacity };
}
const ARCS = [arc(176, 160, 352, 136, 0.45), arc(224, 196, 316, 85, 0.75)];
const HALF_STROKE = 15;
const CIRCLE = { cx: 308, cy: 256, r: 58 };

function onArc(a, x, y) {
  const dx = x - a.cx;
  const dy = y - a.cy;
  // Angle away from the leftward direction; the arc spans |angle| <= a.lo around it.
  const away = Math.abs(Math.atan2(dy, -dx));
  if (away <= a.lo) return Math.abs(Math.hypot(dx, dy) - a.r) <= HALF_STROKE;
  return a.ends.some(([ex, ey]) => Math.hypot(x - ex, y - ey) <= HALF_STROKE); // round caps
}

function shade(x, y) {
  let c = BG;
  for (const a of ARCS) {
    if (onArc(a, x, y)) c = c.map((v, i) => v + (INK[i] - v) * a.opacity);
  }
  if (Math.hypot(x - CIRCLE.cx, y - CIRCLE.cy) <= CIRCLE.r) c = DOT;
  return c;
}

function render(size) {
  const scale = 512 / size;
  const row = size * 3 + 1;
  const raw = Buffer.alloc(row * size);
  for (let py = 0; py < size; py++) {
    raw[py * row] = 0; // filter: none
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0];
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = shade((px + (sx + 0.5) / SS) * scale, (py + (sy + 0.5) / SS) * scale);
          sum[0] += c[0];
          sum[1] += c[1];
          sum[2] += c[2];
        }
      }
      const o = py * row + 1 + px * 3;
      for (let i = 0; i < 3; i++) raw[o + i] = Math.round(sum[i] / (SS * SS));
    }
  }
  return png(size, raw);
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(size, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of SIZES) writeFileSync(join(OUT, `icon-${size}.png`), render(size));
console.log(`icons: wrote ${SIZES.map((s) => `icon-${s}.png`).join(', ')}`);
