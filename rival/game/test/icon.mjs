// Draws game/icon.png (the home-screen picture; iOS wants a bitmap). node game/test/icon.mjs
import { launch, ROOT } from './lib.mjs'
const b = await launch(), p = await b.newPage({ viewport: { width: 512, height: 512 } })
await p.setContent('<body style="margin:0;background:#000"><canvas width=512 height=512></canvas>')
await p.evaluate(() => {
  const x = document.querySelector('canvas').getContext('2d'), S = 372
  const lin = (y0, y1, a) => { const g = x.createLinearGradient(0, y0, 0, y1); a.forEach(([o, c]) => g.addColorStop(o, c)); return g }
  x.fillStyle = lin(0, S, [[0, '#0a1326'], [0.55, '#1c3052'], [1, '#5a6d8c']]); x.fillRect(0, 0, 512, S)
  let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 11; i++) { const w = 34 + r() * 40, h = 50 + r() * 130; x.fillStyle = i % 2 ? '#253a5d' : '#2f4569'; x.fillRect(i * 50 - 20, S - h, w, h) }
  const tower = (cx, tiers, body, edge, lit, glow, spire) => {
    let y = S
    const g = x.createRadialGradient(cx, S - 150, 10, cx, S - 150, 230); g.addColorStop(0, glow); g.addColorStop(1, 'rgba(0,0,0,0)'); x.globalCompositeOperation = 'lighter'; x.fillStyle = g; x.fillRect(0, 0, 512, 512); x.globalCompositeOperation = 'source-over'
    for (const [w, h, n] of tiers) {
      x.fillStyle = body; x.fillRect(cx - w / 2, y - h, w, h + 1); x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(cx + w * 0.22, y - h, w * 0.28, h); x.fillStyle = edge; x.fillRect(cx - w / 2 - 3, y - h, w + 6, 5)
      const sx = (w - 12) / n, m = Math.floor((h - 14) / 25)
      for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { x.fillStyle = lit[r() < 0.8 ? 0 : 1]; x.fillRect(cx - w / 2 + 6 + i * sx + sx * 0.2, y - h + 14 + j * 25, sx * 0.6, 16) }
      y -= h
    }
    x.fillStyle = edge; x.beginPath(); x.moveTo(cx - 17, y + 1); x.lineTo(cx, y - spire); x.lineTo(cx + 17, y + 1); x.fill(); x.fillRect(cx - 2, y - spire - 34, 4, 40)
  }
  tower(158, [[164, 118, 6], [116, 92, 4], [68, 62, 2]], '#8a4a14', '#ffd491', ['#ffe2a4', '#e08f34'], 'rgba(255,160,60,.6)', 44)
  tower(354, [[150, 142, 6], [104, 104, 4], [60, 60, 2]], '#2e5f8a', '#dff1ff', ['#dcf0ff', '#6fb0e2'], 'rgba(110,185,250,.5)', 40)
  const c = x.canvas; for (let y = 0; y < 512 - S; y += 2) { x.globalAlpha = 0.75 * (1 - y / 190); x.drawImage(c, 0, S - 2 - y * 1.5, 512, 2, Math.sin(y * 0.5) * (1 + y * 0.09), S + y, 512, 2) }
  x.globalAlpha = 1; x.fillStyle = lin(S, 512, [[0, 'rgba(8,14,28,.12)'], [1, 'rgba(5,9,18,.8)']]); x.fillRect(0, S, 512, 140); x.fillStyle = 'rgba(200,220,245,.35)'; x.fillRect(0, S - 1, 512, 2)
})
const u = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 180; const y = c.getContext('2d'); y.imageSmoothingQuality = 'high'; y.drawImage(document.querySelector('canvas'), 0, 0, 180, 180); return c.toDataURL('image/png') })
const { writeFileSync } = await import('node:fs'); writeFileSync(ROOT + 'game/icon.png', Buffer.from(u.split(',')[1], 'base64')); await b.close()
