// Keeping the city safe. Two vaults (the running city, and the album of duels and old pictures), each in rotating
// localStorage slots with a checksum and mirrored to IndexedDB. A torn or tampered slot is skipped, never trusted.
import { pack, unpack, SAVE_VERSION, type Game } from '../core/solo.ts'
import type { Tape } from './replay.ts'

export const FORMAT = 1
/** The running city. `at` is the wall clock (ms) that belongs to game.s.t; the difference on return is time away. */
export interface City { format: number; at: number; begun: number; game: Game; duel: Tape | null }
/** Older envelopes are walked up one version at a time. Keyed by the version they come FROM. */
export const MIGRATIONS: Record<number, (o: any) => any> = {}
/** The same for the core's own format (Game.v), before unpack sees it. */
export const CORE_MIGRATIONS: Record<number, (o: any) => any> = {}

const TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; TABLE[i] = c }
export function crc(s: string): string {
  let c = 0xffffffff
  for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i); c = TABLE[(c ^ x) & 255] ^ (c >>> 8); if (x > 255) c = TABLE[(c ^ (x >> 8)) & 255] ^ (c >>> 8) }
  return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0')
}

// ---------- the city as text ----------
export function cityText(c: City): string {
  const { game, ...rest } = c
  return JSON.stringify(rest).slice(0, -1) + ',"game":' + pack(game) + '}'
}
export function cityFrom(text: string): City {
  let o = JSON.parse(text)
  while (o.format < FORMAT) { const m = MIGRATIONS[o.format]; if (!m) throw new Error('This save is from a version this game no longer knows.'); o = m(o) }
  if (o.format > FORMAT) throw new Error('This save is from a newer version of the game.')
  let g = o.game
  while (g && g.v < SAVE_VERSION && CORE_MIGRATIONS[g.v]) g = CORE_MIGRATIONS[g.v](g)
  const game = unpack(JSON.stringify(g))
  for (const x of [game.s.t, game.s.cash[0], game.s.earn[0]]) if (typeof x !== 'number' || !isFinite(x)) throw new Error('This save is damaged.')
  return { format: FORMAT, at: +o.at || 0, begun: +o.begun || 0, duel: o.duel || null, game }
}

// ---------- slots ----------
export interface Shelf { get(k: string): string | null; set(k: string, v: string): void; del(k: string): void }
export const memoryShelf = (): Shelf => { const m = new Map<string, string>(); return { get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v) }, del: k => { m.delete(k) } } }
export function localShelf(): Shelf | null {
  try {
    const l = window.localStorage, k = 'hc.probe'
    l.setItem(k, '1'); l.removeItem(k)
    return { get: k => l.getItem(k), set: (k, v) => l.setItem(k, v), del: k => l.removeItem(k) }
  } catch { return null }
}
export interface Slot { n: number; body: string; key: string }
export const wrap = (n: number, body: string): string => 'HC1|' + n + '|' + crc(n + '|' + body) + '|' + body
export function unwrap(raw: string | null | undefined, key = ''): Slot | null {
  if (!raw || raw.slice(0, 4) !== 'HC1|') return null
  const a = raw.indexOf('|', 4), b = raw.indexOf('|', a + 1)
  if (a < 0 || b < 0) return null
  const n = +raw.slice(4, a), body = raw.slice(b + 1)
  return Number.isInteger(n) && crc(n + '|' + body) === raw.slice(a + 1, b) ? { n, body, key } : null
}

let db: Promise<IDBDatabase | null> | null = null
const patience = <T>(p: Promise<T>, ms: number, other: T): Promise<T> => Promise.race([p, new Promise<T>(r => setTimeout(() => r(other), ms))])
function openDb(): Promise<IDBDatabase | null> {
  return db ||= new Promise(ok => {
    try {
      const r = indexedDB.open('half-the-city', 1)
      r.onupgradeneeded = () => { r.result.createObjectStore('kv') }
      r.onsuccess = () => { r.result.onclose = r.result.onversionchange = () => { try { r.result.close() } catch { /* closing already */ } db = null }; ok(r.result) }
      r.onerror = r.onblocked = () => ok(null)
    } catch { ok(null) }
  })
}
async function idbAll(): Promise<Record<string, string>> {
  const d = await openDb(), out: Record<string, string> = {}
  if (!d) return out
  return new Promise(ok => {
    try { const c = d.transaction('kv').objectStore('kv').openCursor(); c.onsuccess = () => { const q = c.result; if (!q) return ok(out); out[String(q.key)] = String(q.value); q.continue() }; c.onerror = () => ok(out) } catch { ok(out) }
  })
}
async function idbPut(k: string, v: string | null): Promise<boolean> {
  const d = await openDb()
  if (!d) return false
  return new Promise(ok => {
    try { const t = d.transaction('kv', 'readwrite'), o = t.objectStore('kv'); if (v === null) o.delete(k); else o.put(v, k); t.oncomplete = () => ok(true); t.onerror = t.onabort = () => ok(false) } catch { ok(false) }
  })
}
let mirror: Promise<Record<string, string>> | null = null
/** Ask IndexedDB once at the start; Safari may take its time or never answer, so do not wait forever. */
export const readMirror = (): Promise<Record<string, string>> => (mirror ||= patience(idbAll(), 1200, {}))

export class Vault {
  n = 0; ok = true; note = ''
  private last = ''; private mirrored = 0; private at = 0
  readonly name: string; private shelf: Shelf | null; private slots: number; private lazy: number
  constructor(name: string, shelf: Shelf | null, slots = 3, lazy = 30000) { this.name = name; this.shelf = shelf; this.slots = slots; this.lazy = lazy }
  private key(i: number): string { return 'hc.' + this.name + '.' + i }
  /** Every readable copy, newest first. */
  async copies(): Promise<Slot[]> {
    const all: Slot[] = []
    let bad = 0
    const add = (raw: string | null | undefined, k: string) => { if (!raw) return; const x = unwrap(raw, k); if (x) all.push(x); else bad++ }
    for (let i = 0; i < this.slots; i++) { let raw: string | null = null; try { raw = this.shelf ? this.shelf.get(this.key(i)) : null } catch { /* unreadable */ } add(raw, this.key(i)) }
    const m = await readMirror()
    for (let i = 0; i < this.slots; i++) add(m[this.key(i)], 'idb:' + this.key(i))
    all.sort((a, b) => b.n - a.n)
    if (bad) this.note = 'One copy of your city was damaged. An older one was used where needed.'
    for (const s of all) this.n = Math.max(this.n, s.n)
    return all
  }
  /** Newest copy that `read` accepts. */
  async load<T>(read: (body: string) => T): Promise<T | null> {
    for (const c of await this.copies()) { try { return read(c.body) } catch { this.note = 'The newest copy of your city could not be read. The one before it was used.' } }
    return null
  }
  /** Synchronous, so it still works while the page is being closed. hurry: mirror to IndexedDB now. */
  save(body: string, hurry = false): boolean {
    if (body !== this.last) {
      this.n++; this.at = this.n % this.slots
      const raw = wrap(this.n, body), k = this.key(this.at)
      this.ok = false
      if (this.shelf) {
        try { this.shelf.set(k, raw); this.ok = this.shelf.get(k)!.length === raw.length } catch {
          // Full: give up the oldest other copy and try once more. The newest good one is never touched.
          try { if (this.slots > 2) this.shelf.del(this.key((this.n + 1) % this.slots)); this.shelf.set(k, raw); this.ok = true } catch { this.ok = false }
        }
      }
      this.last = body
      if (!this.ok) this.note = 'This browser is not keeping the save where it should. Copy your city as text now and then.'
      this.dirtyRaw = raw
    }
    const now = Date.now()
    if (this.dirtyRaw && (hurry || !this.ok || now - this.mirrored > this.lazy || now < this.mirrored)) {
      const raw = this.dirtyRaw, k = this.key(this.at)
      this.dirtyRaw = null; this.mirrored = now
      idbPut(k, raw).then(y => { if (y && !this.shelf) { this.ok = true; this.note = '' } })
    }
    return this.ok
  }
  private dirtyRaw: string | null = null
  async wipe(): Promise<void> { for (let i = 0; i < this.slots; i++) { try { this.shelf?.del(this.key(i)) } catch { /* nothing to remove */ } await idbPut(this.key(i), null) } this.last = '' }
}
/** Ask the browser not to clear us out when space runs short. */
export async function persist(): Promise<boolean> { try { const s = navigator.storage; return !!s && (((await s.persisted?.()) || (await s.persist?.())) ?? false) } catch { return false } }

// ---------- one tab at a time ----------
/** The newest tab owns the city. `lost` fires in the tab that must stop; it must save first (its save still counts). */
export class Door {
  readonly id = Math.floor(performance.now() * 1000).toString(36) + Date.now().toString(36)
  owner = true
  private ch: BroadcastChannel | null = null; private shelf: Shelf | null; private lost: () => void
  constructor(shelf: Shelf | null, lost: () => void) { this.shelf = shelf; this.lost = lost }
  /** Resolves once any older tab has put its city down. */
  async enter(): Promise<void> {
    let heard = false, wake = () => {}
    const bye = new Promise<void>(r => { wake = r })
    try {
      this.ch = new BroadcastChannel('half-the-city')
      this.ch.onmessage = e => { const m = e.data || {}; if (m.id === this.id) return; if (m.hello && this.owner) { this.leave(); this.ch!.postMessage({ bye: m.id, id: this.id }) } else if (m.bye === this.id) { heard = true; wake() } }
      this.ch.postMessage({ hello: 1, id: this.id })
    } catch { this.ch = null }
    window.addEventListener('storage', e => { if (e.key === 'hc.tab' && e.newValue && e.newValue !== this.id && this.owner) this.leave() })
    await patience(bye, 140, undefined)
    void heard
    try { this.shelf?.set('hc.tab', this.id) } catch { /* the channel is enough */ }
  }
  private leave(): void { this.lost(); this.owner = false }
  /** A tab that slept through the message finds out here. */
  check(): boolean {
    if (!this.owner) return false
    let k: string | null = null
    try { k = this.shelf ? this.shelf.get('hc.tab') : null } catch { /* cannot tell */ }
    if (k && k !== this.id) { this.owner = false; return false }
    return true
  }
}

// ---------- a city you can carry ----------
const MARK = 'HALF-THE-CITY-1'
const b64 = (u: Uint8Array): string => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s) }
const un64 = (s: string): Uint8Array => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u }
export async function exportText(city: string, album: string): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify([city, album]))
  let how = 'P', out = raw
  if (typeof CompressionStream === 'function') {
    try { const s = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw' as CompressionFormat)); out = new Uint8Array(await new Response(s).arrayBuffer()); how = 'Z' } catch { how = 'P'; out = raw }
  }
  const body = b64(out)
  return [MARK, how, crc(body), body].join('.')
}
export async function importText(text: string): Promise<{ city: City; cityBody: string; album: string }> {
  const m = text.replace(/\s+/g, '').match(/HALF-THE-CITY-1\.([ZP])\.([0-9a-f]{8})\.([A-Za-z0-9+/=]+)/)
  if (!m) throw new Error('That is not a city. Copy the whole text, from HALF-THE-CITY to the end.')
  if (crc(m[3]) !== m[2]) throw new Error('Part of the text is missing or changed. Copy it again.')
  let u: Uint8Array = un64(m[3])
  if (m[1] === 'Z') u = inflate(u)
  const [cityBody, album] = JSON.parse(new TextDecoder().decode(u))
  return { city: cityFrom(cityBody), cityBody, album: String(album || '') }
}
/** Raw deflate, unpacked by hand: phones that cannot decompress can still take a city from one that can. */
export function inflate(src: Uint8Array): Uint8Array {
  let out = new Uint8Array(Math.max(4096, src.length * 6)), n = 0, pos = 0, bit = 0, buf = 0
  const need = (x: number) => { if (n + x > out.length) { const b = new Uint8Array(Math.max(out.length * 2, n + x)); b.set(out); out = b } }
  const bits = (k: number): number => { while (bit < k) { if (pos >= src.length) throw new Error('The text ends too early.'); buf |= src[pos++] << bit; bit += 8 } const v = buf & ((1 << k) - 1); buf >>>= k; bit -= k; return v }
  const tree = (len: number[]) => { const c = new Uint16Array(16), o = new Uint16Array(16), s = new Uint16Array(len.length); for (const l of len) c[l]++; c[0] = 0; for (let i = 1; i < 16; i++) o[i] = o[i - 1] + c[i - 1]; len.forEach((l, i) => { if (l) s[o[l]++] = i }); return { c, s } }
  const sym = (t: { c: Uint16Array; s: Uint16Array }): number => { let code = 0, first = 0, idx = 0; for (let l = 1; l < 16; l++) { code |= bits(1); const k = t.c[l]; if (code - k < first) return t.s[idx + code - first]; idx += k; first = (first + k) << 1; code <<= 1 } throw new Error('The text is damaged.') }
  const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
  const DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], DX = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]
  for (let last = 0; !last;) {
    last = bits(1)
    const kind = bits(2)
    if (kind === 0) { buf = 0; bit = 0; const len = src[pos] | (src[pos + 1] << 8); pos += 4; need(len); out.set(src.subarray(pos, pos + len), n); n += len; pos += len; continue }
    let L, D
    if (kind === 1) { const a: number[] = []; for (let i = 0; i < 288; i++) a.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8); L = tree(a); D = tree(new Array(30).fill(5)) }
    else {
      const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4, cl = new Array(19).fill(0), all: number[] = []
      for (let i = 0; i < hc; i++) cl[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = bits(3)
      const C = tree(cl)
      while (all.length < hl + hd) { const s = sym(C); if (s < 16) all.push(s); else { const v = s === 16 ? all[all.length - 1] : 0; let k = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7); while (k--) all.push(v) } }
      L = tree(all.slice(0, hl)); D = tree(all.slice(hl))
    }
    for (;;) {
      const s = sym(L)
      if (s === 256) break
      if (s < 256) { need(1); out[n++] = s; continue }
      const len = LB[s - 257] + bits(LX[s - 257]), q = sym(D), d = DB[q] + bits(DX[q])
      if (d > n) throw new Error('The text is damaged.')
      need(len); for (let i = 0; i < len; i++) { out[n] = out[n - d]; n++ }
    }
  }
  return out.subarray(0, n)
}
