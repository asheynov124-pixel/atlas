// Medallions: seven moguls, the one that learned the city, you, and the city itself. Profiles in night light, drawn in code.
// Everyone but you is lit from the far bank (cold, from the right). You are lit by your own windows (amber, from the left).
type Size = 'small' | 'mid' | 'large'
interface Face { b?: number; br?: number; hump?: number; tip: [number, number]; up?: number; low?: number; chin: [number, number]; jaw?: [number, number]; fat?: number }
const n = (x: number): string => (Math.round(x * 10) / 10).toString()
/** The front of a face, looking right: brow, bridge, nose, lips, chin, jaw. */
function contour(f: Face): string {
  const b = f.b ?? 70, br = f.br ?? 69, [tx, ty] = f.tip, u = f.up ?? 72, l = f.low ?? 71, [cx, cy] = f.chin, [jx, jy] = f.jaw || [46, 68], h = f.hump ?? 0, fat = f.fat ?? 0
  return `C${n(b - 3)} 24 ${n(b)} 31 ${n(b)} 39C${n(b + 0.8)} 42 ${n(b + 1)} 43.500 ${n(b)} 45.500C${n(br)} 46.800 ${n(br)} 47.500 ${n(br + 0.4)} 48.800C${n(br + 1.4 + h)} ${n(50 - h * 0.2)} ${n(tx - 1.6 + h * 0.4)} ${n(ty - 3.4)} ${n(tx)} ${n(ty - 1)}C${n(tx + 0.7)} ${n(ty + 0.7)} ${n(tx - 0.8)} ${n(ty + 1.7)} ${n(tx - 3)} ${n(ty + 1.7)}L${n(u - 1.6)} ${n(ty + 2.6)}C${n(u - 1.4)} ${n(ty + 4.4)} ${n(u - 0.6)} ${n(ty + 5.6)} ${n(u)} ${n(ty + 6.6)}C${n(u)} ${n(ty + 7.8)} ${n(u - 1.8)} ${n(ty + 8)} ${n(u - 2.6)} ${n(ty + 8.2)}C${n(l - 0.6)} ${n(ty + 8.7)} ${n(l + 0.2)} ${n(ty + 9.6)} ${n(l - 0.2)} ${n(ty + 10.9)}C${n(l - 1.8)} ${n(ty + 12)} ${n(l - 2)} ${n(ty + 12.6)} ${n(cx - 1.4)} ${n(cy - 4)}C${n(cx + 0.6)} ${n(cy - 2)} ${n(cx)} ${n(cy + 1)} ${n(cx - 4)} ${n(cy + 2)}C${n(cx - 10)} ${n(cy + 3 + fat)} ${n(jx + 6)} ${n(jy + 5 + fat)} ${n(jx)} ${n(jy)}`
}
const skull = 'M39 44C37 29 47 20 57 20.500'
const head = (f: Face): string => skull + contour(f) + 'C41 62 39 52 39 44Z'
const rim = (f: Face, to = 12): string => `M${n((f.b ?? 70) - 0.4)} 36L${n(f.b ?? 70)} 39C` + contour(f).split('C').slice(2, to).join('C')
interface Pal { hi: string; mid: string; lo: string; bg: [string, string, string]; ring: string; rim: string; lip: string; flip?: boolean }
const COLD: Pal = { hi: '#eef7fc', mid: '#94afc2', lo: '#2c3d50', bg: ['#5d86a6', '#223a52', '#0a1220'], ring: '#a9d5f5', rim: '#e6f4fd', lip: '#7d2434' }
const WARM: Pal = { hi: '#fff0cf', mid: '#d09a5c', lo: '#4a2c18', bg: ['#b0702a', '#4e2d18', '#140c0a'], ring: '#ffc474', rim: '#fff3d6', lip: '#7a2c12', flip: true }
let uid = 0
type Draw = (id: string, p: Pal) => string
function medal(name: string, draw: Draw, p: Pal, size: Size): string {
  const id = 'p' + (++uid).toString(36) + '_'
  return `<svg class="portrait ${size}" viewBox="0 0 100 120" role="img" aria-label="${name}"><defs><radialGradient id="${id}b" cx=".74" cy=".3" r=".92"><stop offset="0" stop-color="${p.bg[0]}"/><stop offset=".46" stop-color="${p.bg[1]}"/><stop offset="1" stop-color="${p.bg[2]}"/></radialGradient><linearGradient id="${id}s" gradientUnits="userSpaceOnUse" x1="77" y1="46" x2="36" y2="56"><stop offset="0" stop-color="${p.hi}"/><stop offset=".3" stop-color="${p.mid}"/><stop offset=".66" stop-color="${p.lo}"/><stop offset="1" stop-color="#121c29"/></linearGradient><linearGradient id="${id}n" gradientUnits="userSpaceOnUse" x1="68" y1="80" x2="40" y2="86"><stop offset="0" stop-color="${p.mid}"/><stop offset=".5" stop-color="${p.lo}"/><stop offset="1" stop-color="#0d1622"/></linearGradient><linearGradient id="${id}c" gradientUnits="userSpaceOnUse" x1="92" y1="84" x2="20" y2="112"><stop offset="0" stop-color="${p.flip ? '#6b4122' : '#38546e'}"/><stop offset=".36" stop-color="${p.flip ? '#2a1a12' : '#131f2e'}"/><stop offset="1" stop-color="#080d16"/></linearGradient><clipPath id="${id}o"><ellipse cx="50" cy="60" rx="45" ry="55"/></clipPath></defs><ellipse cx="50" cy="60" rx="49" ry="59" fill="#0a111c"/><g clip-path="url(#${id}o)"><g${p.flip ? ' transform="matrix(-1 0 0 1 100 0)"' : ''}><rect width="100" height="120" fill="url(#${id}b)"/>${draw(id, p)}</g></g><ellipse cx="50" cy="60" rx="47" ry="57" fill="none" stroke="${p.ring}" stroke-width="1.200"/><ellipse cx="50" cy="60" rx="45" ry="55" fill="none" stroke="#05080e" stroke-width="1.600" opacity=".7"/></svg>`
}
// ---------- parts ----------
const neck = (id: string, w = 0, d = `M${43 - w} 62L${41 - w} 92C48 98 60 97 ${65 + w} 91L${60 + w} 72Z`): string => `<path d="${d}" fill="url(#${id}n)"/><path d="M${45 - w} 70C52 78 58 78 64 74L${61 + w} 84C54 84 48 80 ${45 - w} 70Z" fill="#0b131e" opacity=".55"/>`
const face = (id: string, p: Pal, f: Face): string => `<path d="${head(f)}" fill="url(#${id}s)"/><path d="M52 47C57 52 60 55 60 60 59 66 63 69 64 73 57 75 48 71 43 62 42 54 46 48 52 47Z" fill="#0f1a28" opacity=".26"/>`
const light = (p: Pal, f: Face, o = 0.9, to = 11): string => `<path d="${rim(f, to)}" fill="none" stroke="${p.rim}" stroke-width=".85" stroke-linecap="round" opacity="${o}"/>`
const eye = (y = 48, x = 66, lid = 0, ink = '#0c1520'): string => `<path d="M${x - 5.6} ${y + 0.6}C${x - 3.4} ${y - 1.9 + lid} ${x - 0.6} ${y - 1.9 + lid} ${x + 1.6} ${y - 0.4 + lid * 0.4}" fill="none" stroke="${ink}" stroke-width="1.300" stroke-linecap="round"/><path d="M${x - 3.6} ${y + 0.5}C${x - 2.6} ${y - 1.2 + lid} ${x} ${y - 1.2 + lid} ${x + 1.1} ${y}C${x} ${y + 1.5} ${x - 2} ${y + 1.6} ${x - 3.6} ${y + 0.5}Z" fill="#e9f1f5" opacity=".85"/><circle cx="${x - 0.2}" cy="${y + 0.1 + lid * 0.3}" r="1.250" fill="${ink}"/>`
const browLine = (d: string, w = 1.5, c = '#101a28'): string => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`
const lips = (f: Face, c: string, o = 1): string => { const u = f.up ?? 72, y = f.tip[1] + 6.4, l = f.low ?? 71; return `<path d="M${n(u - 6.4)} ${n(y + 2)}C${n(u - 4)} ${n(y)} ${n(u - 2)} ${n(y - 0.6)} ${n(u - 0.2)} ${n(y)}L${n(u - 2.4)} ${n(y + 1.8)}L${n(l - 0.3)} ${n(y + 3.6)}C${n(l - 2.4)} ${n(y + 4.6)} ${n(l - 4)} ${n(y + 3.6)} ${n(u - 6.4)} ${n(y + 2)}Z" fill="${c}" opacity="${o}"/>` }
const nostril = (f: Face): string => `<path d="M${n(f.tip[0] - 5.4)} ${n(f.tip[1] + 0.8)}C${n(f.tip[0] - 4.6)} ${n(f.tip[1] - 1)} ${n(f.tip[0] - 3)} ${n(f.tip[1] - 0.6)} ${n(f.tip[0] - 2.8)} ${n(f.tip[1] + 1.2)}" fill="none" stroke="#1a2636" stroke-width=".9" stroke-linecap="round"/>`
const ear = (id: string, x = 46, y = 52): string => `<path d="M${x} ${y - 4}C${x + 4.6} ${y - 6} ${x + 6} ${y - 1} ${x + 3.4} ${y + 3}C${x + 2.6} ${y + 6} ${x - 0.6} ${y + 6} ${x - 0.6} ${y + 2}Z" fill="url(#${id}n)" stroke="#0c1520" stroke-width=".7"/><path d="M${x + 1.2} ${y - 2}C${x + 3.4} ${y - 2.6} ${x + 3.6} ${y} ${x + 2} ${y + 1.6}" fill="none" stroke="#0c1520" stroke-width=".7"/>`
const lines = (d: string, c = '#1a2838', w = 0.7, o = 0.7): string => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" opacity="${o}"/>`

// ---------- the cast ----------
const pia: Draw = (id, p) => {
  const f: Face = { b: 69, br: 67.5, tip: [74, 56], up: 70, low: 69.5, chin: [69.5, 74], jaw: [47, 70], fat: 3 }
  return `<path d="M0 124C4 98 22 90 38 86L64 86C82 90 96 100 100 124Z" fill="url(#${id}c)"/><path d="M34 88C44 99 60 100 70 88L77 93C66 108 40 108 28 92Z" fill="#cfd9dc"/><path d="M34 88C44 99 60 100 70 88" fill="none" stroke="#f6fbff" stroke-width="1" opacity=".7"/>
${neck(id, 3)}${face(id, p, f)}<path d="M57 57C61 55 65 56 66 60 65 64 60 65 57 62Z" fill="#c98a78" opacity=".32"/>
<path d="M63 25C57 14 36 13 27 28 20 42 25 60 35 70 40 75 46 78 51 79 46 71 44 62 46 54 48 44 56 38 70 35 70 30 67 27 63 25Z" fill="#4f6e40"/><path d="M63 25C57 14 36 13 27 28" fill="none" stroke="#dff0cf" stroke-width="1.300" opacity=".9"/><path d="M69 34C56 36 46 42 43 54 41 64 44 72 49 78" fill="none" stroke="#9dbf88" stroke-width="1.100"/>
<path d="M57 19C46 24 36 36 34 52M48 16C38 22 30 34 28 48M64 27C54 30 44 38 40 50" fill="none" stroke="#243a1e" stroke-width=".9" opacity=".8"/><g fill="#f1f7ee" opacity=".75"><circle cx="50" cy="26" r="1.100"/><circle cx="41" cy="33" r="1.100"/><circle cx="57" cy="29" r="1"/><circle cx="35" cy="44" r="1.100"/><circle cx="33" cy="58" r="1.100"/><circle cx="40" cy="22" r="1"/><circle cx="31" cy="35" r="1"/><circle cx="39" cy="66" r="1"/></g>
<path d="M27 66C19 68 14 76 17 84 24 82 30 78 34 72ZM30 70C24 78 24 86 28 92 34 86 36 80 36 74Z" fill="#3f5a33"/><path d="M68 34C62 33 56 36 52 41 56 38 62 37 69 38.500Z" fill="#c9d6de"/>
${browLine('M59 43.500C62 41.600 66 41.600 68.500 43', 1.5, '#5a6876')}${eye(48.6, 65.6, 0.3)}${nostril(f)}${lips(f, '#8a3a3a')}${lines('M58 50L55 49M58.200 51.500L55.500 52M61 62C62 65 62 67 61 69M60 55C62 54.500 64 54.500 66 55')}${light(p, f)}
<circle cx="47.500" cy="70" r="4.200" fill="none" stroke="#ffd58c" stroke-width="1.400"/><path d="M50.800 67.600A4.200 4.200 0 0 1 51.300 72" fill="none" stroke="#fff3cf" stroke-width="1.400"/>`
}
const bruno: Draw = (id, p) => {
  const f: Face = { b: 71.5, br: 69, tip: [75.5, 54.5], up: 71, low: 70, chin: [72, 76], jaw: [44, 70], fat: 2, hump: 1.6 }
  return `<path d="M-4 124C-2 96 16 88 34 84L68 84C88 88 102 98 104 124Z" fill="url(#${id}c)"/><path d="M36 84L52 104 70 84 78 88 56 118H46L26 88Z" fill="#1b2a3a"/><path d="M70 84L78 88 60 112" fill="none" stroke="#6f93ae" stroke-width="1"/>
${neck(id, 7)}${ear(id, 44, 52)}${face(id, p, f)}
<path d="M46 56C48 63 55 65 61 63 65 61.500 69 60.500 73 61.500 71 64 72 66 72 67.500 74 72 75 78 72 83 66 92 52 94 44 84 39 76 41 64 43 55Z" fill="#141c26"/><path d="M73 61.500C71 64 72 66 72 67.500 74 72 75 78 72 83 69 87 66 89 62 90" fill="none" stroke="#9fc0d6" stroke-width="1.200"/>
<path d="M50 66C52 74 56 80 60 86M56 67C58 74 62 80 65 84M46 66C47 74 50 82 54 88M62 68C64 73 67 77 69 80M66 66.500C68 70 70 73 71 76" fill="none" stroke="#3f5a70" stroke-width=".8"/><path d="M64.500 64.600C67 63.600 69.500 63.800 71.500 64.800L69 66.300Z" fill="#5a2430"/>
<path d="M36 44C33 32 42 24 56 23.500 66 23.500 72 28 73.500 34L83 38C84 40 82 41.500 79 41.200L62 39.500C52 38.500 42 40 36 44Z" fill="#23303f"/><path d="M27 38C24 22 42 12 58 16 70 19 75 26 74 34 62 30 42 30 27 38Z" fill="#2e4052"/><path d="M40 16.500C50 12.500 66 16 72 26 73.600 29 74 32 74 34L83 38" fill="none" stroke="#c5e4f8" stroke-width="1.200" opacity=".9"/><path d="M44 16C44 22 42 27 38 32M57 15.500C60 20 61 25 60 30" fill="none" stroke="#1a2634" stroke-width="1"/>
<path d="M35 33L73 30.500 73.400 35 36 38.500Z" fill="#15100d"/><ellipse cx="61" cy="31" rx="7.200" ry="6" fill="#8a5a34"/><ellipse cx="61" cy="31" rx="5.200" ry="4.200" fill="#152536"/><path d="M58 29.500C60 27.500 63 27.500 65 29" stroke="#dff1fd" stroke-width="1.300" fill="none"/><ellipse cx="73" cy="30.500" rx="2.800" ry="5.200" fill="#b57a48"/><path d="M54.500 28C56 25.500 59 25 61 25" stroke="#ffcf98" stroke-width=".9" fill="none"/>
${browLine('M58 44C62 41.500 67 41.500 70.500 43.600', 2.4)}${eye(48.4, 66, 0.5)}${nostril(f)}${light(p, f, 0.8, 7)}<path d="M55 52C58 54 62 55 64 54.500M57 58L62 57" stroke="#0f1822" stroke-width="1.600" opacity=".4" stroke-linecap="round"/>`
}
const vale: Draw = (id, p) => {
  const f: Face = { b: 69.5, br: 68.5, tip: [75, 55], up: 71.5, low: 70.8, chin: [69.5, 72], jaw: [47, 66] }
  const one = (k: number): string => `${neck(id, -2)}${face(id, p, f)}
<path d="M64 24C54 12 34 16 30 31 27 44 33 54 38 58 42 54 41 48 45 44 50 42 52 38 54 33 60 35 66 37 70 38 70 31 68 27 64 24Z" fill="${k ? '#0f1826' : '#24374a'}"/><path d="M64 24C54 12 36 16 31 30" fill="none" stroke="#c5e4f8" stroke-width="1.300" opacity=".9"/><path d="M62 26C54 20 44 22 38 32M60 30C52 27 46 32 42 42" fill="none" stroke="#5f86a4" stroke-width=".8"/>
<path d="M36 54C30 58 27 66 31 74 35 70 41 66 42 58Z" fill="${k ? '#0f1826' : '#24374a'}"/>${browLine('M60 43.200C63 41.200 66.500 41 69 42.500', 1.2)}${eye(48, 66, k ? 0 : 0.5)}${nostril(f)}${lips(f, '#8a2c40')}${light(p, f)}<path d="M45.500 62V69" stroke="#dff1fd" stroke-width=".9"/><circle cx="45.500" cy="71" r="2" fill="${k ? '#ffe2a4' : '#bfe3fb'}"/>`
  let fur = ''
  for (let i = 0; i < 34; i++) { const t = i / 33, x = -2 + t * 104, y = 96 - Math.sin(t * 3.14) * 9 + (i % 2) * 2.4; fur += `M${n(x)} ${n(y + 9)}Q${n(x - 1.5)} ${n(y)} ${n(x + 2.6)} ${n(y - 5)}` }
  return `<g transform="translate(18 -3) scale(.96)">${one(0)}</g><g transform="translate(-10 6)">${one(1)}</g>
<path d="M-4 124V104C10 90 34 84 50 88 68 84 90 90 104 104V124Z" fill="#2a1c26"/><path d="${fur}" fill="none" stroke="#d9a5b0" stroke-width="1.500" stroke-linecap="round" opacity=".8"/><path d="${fur}" transform="translate(2 9)" fill="none" stroke="#8d5a68" stroke-width="1.600" stroke-linecap="round" opacity=".8"/><path d="${fur}" transform="translate(-1 18)" fill="none" stroke="#5a3947" stroke-width="1.800" stroke-linecap="round"/>
<g transform="rotate(9 52 22)"><path d="M37 21L35-6C45-10 62-10 71-6L69 20C60 23 46 24 37 21Z" fill="#101a29"/><path d="M36.600 15L36.200 9C46 12 60 12 70 8.500L69.500 14.500C60 17.500 46 18 36.600 15Z" fill="#b66a7a"/><path d="M22 23C32 17 74 15 86 20 88 24 80 27 68 28 50 30 28 30 22 27Z" fill="#0c1420"/><path d="M71-6L69 18M69 17.500C77 17.500 84 18.500 86 20 88 24 80 27 68 28" fill="none" stroke="#d9eefb" stroke-width="1.300"/></g>`
}
const odile: Draw = (id, p) => {
  const f: Face = { b: 68.5, br: 68, tip: [76.5, 55], up: 70.5, low: 70, chin: [71, 74], jaw: [46, 66], hump: 2.2 }
  return `<path d="M8 124C12 104 26 96 40 92L63 92C78 96 88 104 92 124Z" fill="url(#${id}c)"/><path d="M63 92C78 96 88 104 92 124" fill="none" stroke="#6f93ae" stroke-width="1"/>
<path d="M43 60L42 95C49 100 58 99 63 94L59 72Z" fill="url(#${id}n)"/>${face(id, p, f)}
<path d="M66 30C62 20 48 16 38 22 30 27 28 38 32 48 36 54 42 54 44 48 46 41 54 37 68.500 37 69 34 68 32 66 30Z" fill="#8ea3b2"/><circle cx="32" cy="53" r="10.500" fill="#7f95a5"/><path d="M24 48C28 43 36 44 39 49M23 53C28 49 36 50 38 56M26 59C30 56 34 57 36 61M66 32C54 29 42 33 37 46M60 27C50 25 41 29 35 40" fill="none" stroke="#3b5064" stroke-width="1"/><path d="M30 43C36 42 42 47 42 53" fill="none" stroke="#f4fbff" stroke-width="1.100"/>
<path d="M36 26L34 12C44 8 60 8 68 13L67.500 27C58 23.500 46 23 36 26Z" fill="#3f6a63"/><path d="M34 12C44 8 60 8 68 13 60 16.500 44 16.500 34 12Z" fill="#6fa097"/><path d="M36 25.500C46 22.500 58 23 67.500 26.500M68 13L67.500 27" fill="none" stroke="#d4f7ee" stroke-width="1.200"/><path d="M50 8.500V3.500" stroke="#d4f7ee" stroke-width="1"/><circle cx="50" cy="3" r="1.800" fill="#eef7fc"/>
${ear(id, 44, 54)}<circle cx="47" cy="62" r="2.200" fill="#eef7fc"/><circle cx="46.300" cy="62.700" r="1" fill="#7f9bb0"/>
${browLine('M59 42C62 39 66 38.800 68.500 40.600', 1.1)}${eye(48, 65.4, 1.2)}${nostril(f)}${lips(f, '#8c1f35')}${lines('M60 58C62 60 63 63 62.500 67M57.500 49L55 48')}${light(p, f)}
<path d="M39 78C46 84 58 85 65 80L67 95C58 100 46 100 38 95Z" fill="#dfeaf0"/><path d="M39 78C46 84 58 85 65 80L67 95" fill="none" stroke="#f8fdff" stroke-width="1.200"/><path d="M44 82L43 97M49 83.500V98.500M54.500 84V98.500M60 82.800L61 97.300" stroke="#9db5c6" stroke-width=".7"/><ellipse cx="52" cy="91" rx="3" ry="3.800" fill="#3f6a63" stroke="#d4f7ee" stroke-width=".9"/>
<g fill="none" stroke="#9cb6b0" stroke-width="1.500"><circle cx="76" cy="107" r="6"/><path d="M74 113L70 124M71 121L67.500 120M77.500 113L79 124M79 121L82.500 120"/></g>`
}
const cass: Draw = (id, p) => {
  const f: Face = { b: 69.5, br: 68.5, tip: [76, 53.5], up: 71, low: 70.5, chin: [71, 72.5], jaw: [46, 66] }
  return `<path d="M2 124C6 98 22 91 40 87L63 87C80 91 94 100 98 124Z" fill="url(#${id}c)"/>
<path d="M44 44C28 44 18 56 20 76 14 78 10 74 8 70 10 84 20 92 32 92 42 90 48 80 48 66Z" fill="#17222f"/><path d="M40 50C28 54 24 66 26 80M44 56C34 62 32 74 34 86M20 76C18 80 14 82 10 80" fill="none" stroke="#4f7391" stroke-width=".9"/>
${neck(id, -1)}${face(id, p, f)}${ear(id, 45, 52)}
<path d="M64 27C56 18 40 20 36 32 33 42 35 52 40 57 44 53 44 48 47 44 50 39 56 36 60 33 63 36 67 39 71 41 71 34 68 30 64 27Z" fill="#17222f"/><path d="M61 31C64 36 68 39 71 41M58 27C54 30 48 36 45 44" fill="none" stroke="#6f93ae" stroke-width=".9"/>
<g transform="rotate(-21 44 26)"><path d="M22 28C20 14 32 7 46 7 60 7 70 13 69 27Z" fill="#dfeaf2"/><path d="M46 7C60 7 70 13 69 27" fill="none" stroke="#fff" stroke-width="1.400"/><path d="M34 9C31 14 30 20 30 26M46 7V25M57 9C60 14 61 20 61 26" fill="none" stroke="#9db5c6" stroke-width=".8"/><path d="M21 25C34 21.500 58 21.500 70 25L70.500 32C58 28.500 34 28.500 21 32Z" fill="#c23b36"/><path d="M21 25C34 21.500 58 21.500 70 25" fill="none" stroke="#ffb3a6" stroke-width="1"/><path d="M22 30C16 34 12 40 12 46M25 31C20 37 19 42 21 48" fill="none" stroke="#c23b36" stroke-width="2.600"/></g>
${browLine('M59 42C62 39.400 66 39.600 69 42.600', 1.6)}${eye(47.6, 65.4, -0.2)}${nostril(f)}
<path d="M58 60C61.500 62 67 62 71.600 60.200 71.600 64.400 68 68.300 63.800 67.800 60.500 67.400 58.500 64 58 60Z" fill="#2a0f16"/><path d="M59 60.700C62.500 62.300 67 62.300 71.200 60.800L70.600 63.200C67 64.600 62.800 64.400 60 63Z" fill="#fbfdfe"/><path d="M58 60C61.500 62 67 62 71.600 60.200" fill="none" stroke="#8c2a35" stroke-width="1.100"/>${lines('M56.500 57C55 59.500 55 62.500 56.500 65.500M54.500 50L52 49', '#1a2838', 0.8)}<path d="M57 53l.1 0M60 54.500l.1 0M58.500 56l.1 0M62 55.500l.1 0" stroke="#3a4c60" stroke-width="1.200" stroke-linecap="round" opacity=".6"/>${light(p, f)}
<path d="M41 80C32 82 24 90 22 104L44 116 50 92Z" fill="#0d1520"/><path d="M63 80C72 82 80 90 82 104L58 116 52 92Z" fill="#121d2b"/><path d="M63 80C72 82 80 90 82 104" fill="none" stroke="#c5e4f8" stroke-width="1.200"/><path d="M41 80C32 82 24 90 22 104" fill="none" stroke="#4f7391" stroke-width="1"/><path d="M45 82C48 90 58 90 60 82L57 106 50 106Z" fill="#c23b36"/>
<path d="M44 82C46 96 52 100 60 82" fill="none" stroke="#e0b46a" stroke-width=".9"/><g fill="none" stroke="#ffd58c" stroke-width="1.200"><circle cx="50" cy="96" r="2.200"/><path d="M50 98V105H52.500M50 103H52"/><circle cx="54.500" cy="95" r="1.800"/><path d="M55 97L57 103 59 102.500"/></g>`
}
const sable: Draw = (id, p) => {
  const f: Face = { b: 69, br: 68.5, tip: [75.5, 57], up: 70, low: 69, chin: [69, 77], jaw: [46, 72] }
  return `<rect width="100" height="120" fill="#060b14" opacity=".45"/><path d="M-4 124C0 100 14 92 30 86L68 84C88 92 100 104 104 124Z" fill="#05080f"/>
<g opacity=".8">${face(id, p, f)}</g><path d="M39 44C38 58 42 70 52 77L58 60 60 40Z" fill="#070c15" opacity=".72"/>
<path d="M30 92C30 74 36 62 44 60 50 68 60 74 71 70 74 76 76 84 74 94L56 116Z" fill="#090f1a"/><path d="M44 60C50 68 60 74 71 70 74 76 76 84 74 94" fill="none" stroke="#86acc6" stroke-width="1.100"/><path d="M68 84C88 92 100 104 104 124" fill="none" stroke="#4f7391" stroke-width="1"/>
<path d="M22 40C34 34 60 31 86 37 88 39 86 42 82 42 62 38 40 41 26 46 21 46 19 42 22 40Z" fill="#0b121e"/><path d="M30 38C28 24 33 14 42 14 47 14 50 17 53 16 60 13 70 18 71 34 58 32 42 33 30 38Z" fill="#101a29"/><path d="M30.500 37.500C44 32.500 60 31.500 71 34L70.500 29C58 27 42 28 30 32.500Z" fill="#060a12"/><path d="M53 16C60 13 70 18 71 34M71 34C77 35 82 36 86 37 88 39 86 42 82 42" fill="none" stroke="#bfe0f6" stroke-width="1.200"/>
<path d="M58 45C62 43.600 66 43.800 69 45.500L68 52C64 53 60 51.500 58 49Z" fill="#050911" opacity=".8"/><circle cx="66" cy="49.200" r="4.700" fill="#cfeaff" opacity=".9"/><circle cx="66" cy="49.200" r="4.700" fill="none" stroke="#f4fbff" stroke-width="1"/><path d="M63 47.200C65 45.800 67 45.800 69 47.200L64 51.500Z" fill="#fff"/><path d="M62.500 52.500C58 60 58 68 62 78" fill="none" stroke="#9cc3df" stroke-width=".7"/>
${nostril(f)}<path d="M62 64.600C65 63.700 68 63.900 69.500 64.400" stroke="#0c1520" stroke-width="1.100" fill="none"/>${light(p, f, 0.8, 9)}`
}
const ida: Draw = (id, p) => {
  const f: Face = { b: 68.5, br: 67.8, tip: [73.8, 54], up: 69.8, low: 69.3, chin: [68.5, 72], jaw: [47, 65] }
  return `<path d="M0 124C4 100 20 92 38 87L64 87C82 92 96 101 100 124Z" fill="url(#${id}c)"/>
<path d="M40 48C32 56 30 70 34 82 40 84 46 80 48 72Z" fill="#33241f"/><path d="M38 54C34 62 34 72 37 81M43 58C40 66 40 74 42 80" fill="none" stroke="#8a6a58" stroke-width=".8"/>
${neck(id, -2)}${face(id, p, f)}
<path d="M66 33C58 28 44 30 38 40 36 48 38 55 42 58 45 54 45 49 48 45 53 41 62 40 69 40Z" fill="#33241f"/><path d="M66 36C56 34 47 38 43 47M62 38C60 42 58 45 55 47" fill="none" stroke="#8a6a58" stroke-width=".9"/>
${ear(id, 45, 53)}
<path d="M26 37C18 24 28 10 46 9 64 8 76 18 74 32 60 27 42 28 26 37Z" fill="#3e6a9e"/><path d="M46 9C64 8 76 18 74 32" fill="none" stroke="#dcecf8" stroke-width="1.400"/><path d="M48 9C42 14 37 23 35 32M49 9C54 14 57 21 58 28M48 9C34 12 26 22 26 34" fill="none" stroke="#1f3a5c" stroke-width="1"/><circle cx="48.500" cy="9" r="2" fill="#6f9cd0"/><path d="M55 30C64 28 76 30 83 36 84 38 82 39.500 79 39 70 36 62 35.500 54 37Z" fill="#274b75"/><path d="M74 31C78 32.500 81 34 83 36 84 38 82 39.500 79 39" fill="none" stroke="#dcecf8" stroke-width="1.200"/>
<path d="M22 21L66 32" stroke="#f0c46a" stroke-width="2.600"/><path d="M22 20.200L66 31.200" stroke="#fff0c8" stroke-width=".8"/><path d="M66 30.700L71 33.200 65.500 33.400Z" fill="#f3e5c6"/><path d="M22 21L18.500 20.100" stroke="#c98a7a" stroke-width="2.800"/>
${browLine('M59 43C62 41.200 66 41.200 68.500 42.600', 1.2, '#2a1c18')}${eye(48.4, 65.4, -0.2)}
<circle cx="64.800" cy="48.800" r="6" fill="#cfe8fb" opacity=".16"/><circle cx="64.800" cy="48.800" r="6" fill="none" stroke="#e6f4fd" stroke-width="1.100"/><path d="M61 45C63 43.200 66 43 68.300 44.200" fill="none" stroke="#fff" stroke-width="1.100"/><path d="M58.800 48.400L47 50" stroke="#c5e4f8" stroke-width=".9"/>
${nostril(f)}${lips(f, '#8a4650')}${light(p, f)}
<path d="M42 78C34 82 28 90 28 100L48 114 52 92Z" fill="#16243a"/><path d="M62 78C70 82 76 90 77 100L58 114 53 92Z" fill="#1c2e49"/><path d="M62 78C70 82 76 90 77 100L58 114" fill="none" stroke="#9cc3df" stroke-width="1.100"/><path d="M45 84C50 89 58 89 61 84L58 104 50 104Z" fill="#dce9f2"/>
<g transform="rotate(-8 80 108)"><path d="M68 98H88V124H68Z" fill="#e4d2ac"/><path d="M68 98H88V124H68ZM71 98V124" fill="none" stroke="#5b432c" stroke-width="1"/><path d="M66 107H90M79 96V124" stroke="#7a2c12" stroke-width="1.100"/></g>`
}
/** The Lodger: a head with nobody in it, only the city, seen from above at night, with every window where you left it. */
const champion: Draw = (id, p) => {
  const f: Face = { b: 70, br: 69, tip: [75.5, 55], up: 71.5, low: 71, chin: [70.5, 74], jaw: [46, 67] }
  let s = 77, w = ''
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
  for (let y = 14; y < 122; y += 5.2) for (let x = 2; x < 100; x += 4.3) { const q = r(), k = r(); if (q < 0.4) continue; w += `<rect x="${n(x + r())}" y="${n(y)}" width="${q > 0.9 ? 2.8 : 1.700}" height="${k > 0.5 ? 2.8 : 2}" fill="${k > 0.74 ? '#ffc474' : k > 0.7 ? '#fff3d6' : '#9fd0f3'}" opacity="${n(0.25 + q * 0.75)}"/>` }
  return `<rect width="100" height="120" fill="#04070d" opacity=".5"/><g stroke="#4b7391" stroke-width=".5" opacity=".6"><path d="M0 30L100 52M0 58L100 80M0 86L100 108M22 0L10 120M50 0L42 120M80 0L76 120"/></g><clipPath id="${id}h"><path d="M39 44C34 24 48 14 60 18${contour(f)}L61 76C60 80 61 84 63 88 78 92 94 102 98 124H2C6 100 22 92 40 88 43 80 44 74 46 67 41 62 39 52 39 44Z"/></clipPath><g clip-path="url(#${id}h)"><rect width="100" height="124" fill="#070c15"/>${w}<path d="M30 0L46 124" stroke="#070c15" stroke-width="2.400"/><path d="M0 70L100 88" stroke="#070c15" stroke-width="3"/><path d="M0 70L100 88" stroke="#a9d5f5" stroke-width=".6" stroke-dasharray="3 2"/><rect x="0" width="52" height="124" fill="#070c15" opacity=".35"/></g><path d="M60 18${contour(f).split('C').slice(0, 13).join('C')}" fill="none" stroke="#f1f9ff" stroke-width="1.300"/><path d="M39 44C34 24 48 14 60 18" fill="none" stroke="#6fb3e6" stroke-width="1"/><path d="M63 88C78 92 94 102 98 124" fill="none" stroke="#a9d5f5" stroke-width="1"/><path d="M61 47.500H69V50.500H61Z" fill="#fff"/><path d="M61 47.500H69V50.500H61Z" fill="none" stroke="#a9d5f5" stroke-width=".8"/>`
}
const player: Draw = (id, p) => {
  const f: Face = { b: 70, br: 69, tip: [75.5, 55], up: 71, low: 70.5, chin: [71.5, 74], jaw: [46, 68] }
  return `<path d="M2 124C6 100 22 92 38 88L64 88C80 92 94 101 98 124Z" fill="url(#${id}c)"/><path d="M40 86C34 80 34 74 40 72 48 80 58 82 66 78 69 82 68 88 64 94L52 106Z" fill="#7a2c12"/><path d="M40 72C48 80 58 82 66 78 69 82 68 88 64 94" fill="none" stroke="#ffcf98" stroke-width="1.100"/>
<path d="M43 62L42 84C50 88 58 86 63 80L60 70Z" fill="url(#${id}n)"/>${ear(id, 45, 52)}${face(id, p, f)}
<path d="M34 45C31 30 42 22 56 22 66 22 71 27 72 34 60 35 48 36 44 44 43 50 42 54 38 56 35 53 34 49 34 45Z" fill="#2a1710"/><path d="M20 38C32 31 58 28 84 34 87 36 85 39 81 39 62 35.500 40 38 25 43 19 43 17 40 20 38Z" fill="#3a2114"/><path d="M31 35C29 22 35 12 46 11 52 10.500 54 14 58 13 66 13 71 20 71.500 32 58 30 42 31 31 35Z" fill="#4a2b18"/><path d="M31 35C44 31 58 29.500 71.500 32L71 27C58 25 42 26 30.500 30Z" fill="#170d09"/><path d="M58 13C66 13 71 20 71.500 32 76 32.700 80 33.300 84 34 87 36 85 39 81 39" fill="none" stroke="#ffe0a8" stroke-width="1.300"/>
${browLine('M59 43.500C62 41.500 66.500 41.400 69.500 43.200', 1.7, '#24120a')}${eye(48.2, 66, 0, '#1a0d08')}${nostril(f)}${lips(f, '#8a3a24', 0.85)}${light(p, f)}`
}
/** The city itself, when no person speaks: a street lamp in fog. */
const city: Draw = id => `<path d="M0 124V92L12 88V74H24V86L34 82V68L42 62 50 68V84H62V72H76V88L88 82V94H100V124Z" fill="#0a121e"/><g fill="#ffc474"><path d="M15 79h2.500v3H15zM19 79h2.500v3H19zM37 73h2.500v3.500H37zM43 73h2.500v3.500H43zM66 78h2.500v3H66zM71 78h2.500v3H71zM92 99h2.500v3H92zM5 97h2.500v3H5zM55 90h2.500v3H55z"/></g><g fill="#a9d5f5"><path d="M37 80h2.500v3.500H37zM71 84h2.500v3H71zM27 92h2.500v3H27zM82 92h2.500v3H82z"/></g><radialGradient id="${id}g"><stop offset="0" stop-color="#ffdf9e" stop-opacity=".75"/><stop offset=".35" stop-color="#ffc474" stop-opacity=".32"/><stop offset="1" stop-color="#ffc474" stop-opacity="0"/></radialGradient><circle cx="50" cy="39" r="36" fill="url(#${id}g)"/><path d="M50 52V118" stroke="#05080e" stroke-width="3.400"/><path d="M50 52V118" stroke="#6a4a2a" stroke-width=".9"/><path d="M42 30L45 48H55L58 30Z" fill="#ffe9c4"/><path d="M42 30L45 48H55L58 30ZM40 30H60L50 20ZM50 30V48M44 50H56" fill="none" stroke="#05080e" stroke-width="1.800" stroke-linejoin="round"/><path d="M40 30H60L50 20Z" fill="#05080e"/><ellipse cx="50" cy="38" rx="3" ry="5" fill="#fff"/>`
const ALL: Record<string, [string, Draw, Pal]> = {
  pia: ['Nonna Pia', pia, COLD], bruno: ['Bruno Kladd', bruno, COLD], vale: ['The Vale Twins', vale, COLD], odile: ['Odile Marchetti', odile, COLD], cass: ['Cass Orlov', cass, COLD], sable: ['Mr Sable', sable, COLD], ida: ['Ida Quill', ida, COLD],
  champion: ['The Lodger', champion, COLD], you: ['You', player, WARM], city: ['The city', city, { ...COLD, ring: '#ffc474', bg: ['#33506e', '#16263a', '#080e18'] }],
}
/** SVG markup of a medallion. who: a mogul's id, 'champion', 'you' or 'city'. */
export function portrait(who: string, size: Size = 'small'): string { const a = ALL[who] || ALL.city; return medal(a[0], a[1], a[2], size) }
export const PEOPLE = Object.keys(ALL)
