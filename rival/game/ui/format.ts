// Numbers, times and shares as a person would say them.
const NAMES = ['thousand', 'million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion', 'octillion', 'nonillion', 'decillion', 'undecillion', 'duodecillion', 'tredecillion', 'quattuordecillion', 'quindecillion', 'sexdecillion', 'septendecillion', 'octodecillion', 'novemdecillion', 'vigintillion']
const group = (n: number): string => { const s = String(n); return s.length < 4 ? s : s.replace(/\B(?=(\d{3})+$)/g, ',') }
const three = (x: number): string => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2))
const trim = (s: string): string => (s.includes('.') ? s.replace(/\.?0+$/, '') : s)
/** [figure, word]: ['48.3', 'million'], ['14,087', '']. Full figures up to a million minus one. Never rounds up to more than you have. */
export function fig(n: number): [string, string] {
  if (!(n > 0)) return ['0', '']
  if (n < 10 && n % 1 > 0.049) return [(Math.floor(n * 10) / 10).toFixed(1), '']
  if (n < 1e6) return [group(Math.floor(n)), '']
  let i = 1, u = 1e6
  while (n >= u * 1000 && i < NAMES.length - 1) { u *= 1000; i++ }
  const x = n / u, k = x >= 100 ? 1 : x >= 10 ? 10 : 100
  return [three(Math.floor(x * k + 1e-9) / k), NAMES[i]]
}
/** '48.3 million' */
export function money(n: number): string { const f = fig(n); return f[1] ? trim(f[0]) + ' ' + f[1] : f[0] }
/** A price: rounds up, so what it says is always enough. */
export function price(n: number): string {
  if (n < 1e6) return group(Math.ceil(n - 1e-6))
  let i = 1, u = 1e6
  while (n >= u * 1000 && i < NAMES.length - 1) { u *= 1000; i++ }
  let x = n / u, k = x >= 100 ? 1 : x >= 10 ? 10 : 100
  x = Math.ceil(x * k - 1e-6) / k
  return x >= 1000 ? price(u * 1000) : trim(three(x)) + ' ' + NAMES[i]
}
/** For narrow places: '452 thousand', '3.3 million', '980'. */
export function short(n: number): string {
  const a = Math.abs(n)
  if (a < 10) return a % 1 > 0.049 ? a.toFixed(1) : a.toFixed(0)
  if (a < 1e4) return group(Math.round(a))
  if (a < 999500) return trim(three(a / 1e3)) + ' thousand'
  return money(a)
}
/** On the map, where there is room for five signs: '452k', '3.3m'. Only ever next to a place. */
export function tiny(n: number): string {
  const a = Math.abs(n)
  if (a < 10) return a % 1 > 0.049 ? a.toFixed(1) : a.toFixed(0)
  if (a < 1e4) return group(Math.round(a))
  const S = ['k', 'm', 'bn', 'tn', 'qd', 'qn', 'sx', 'sp', 'oc', 'no', 'dc']
  let i = 0, u = 1e3
  while (a >= u * 1000 && i < S.length - 1) { u *= 1000; i++ }
  if (a / u >= 999.5 && i < S.length - 1) { u *= 1000; i++ }
  return trim(three(a / u)) + S[i]
}
export const signed = (n: number, f = short): string => (n < 0 ? '\u2212' : '+') + f(n)
const plural = (n: number, w: string): string => n + ' ' + w + (n === 1 ? '' : 's')
/** '40 seconds', '3 minutes', '2 hours', '3 days' (real time). */
export function span(sec: number): string {
  if (!(sec < 1e9)) return 'a very long time'
  if (sec < 1) return 'a moment'
  if (sec < 90) return plural(Math.ceil(sec), 'second')
  if (sec < 5400) return plural(Math.round(sec / 60), 'minute')
  if (sec < 129600) return plural(Math.round(sec / 3600), 'hour')
  return plural(Math.round(sec / 86400), 'day')
}
/** '2 min 20 s' for a round. */
export function clock(sec: number): string { const m = Math.floor(sec / 60), s = Math.round(sec % 60); return m ? m + ' min' + (s ? ' ' + s + ' s' : '') : s + ' s' }
const W = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
export const word = (n: number): string => W[n] || group(n)
export const Word = (n: number): string => cap(word(n))
export const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s)
const O = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth']
export const ordinal = (n: number): string => O[n] || n + (n % 100 > 10 && n % 100 < 14 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th')
/** 0..1 as a part anybody can picture. */
export function share(x: number): string {
  const t: [number, string][] = [[0.025, 'almost nothing'], [0.075, 'a twentieth'], [0.14, 'a tenth'], [0.22, 'a fifth'], [0.29, 'a quarter'], [0.4, 'a third'], [0.58, 'half'], [0.7, 'two thirds'], [0.82, 'three quarters'], [0.985, 'nearly all']]
  for (const [a, w] of t) if (x < a) return w
  return 'everything'
}
export const an = (w: string): string => (/^[aeiou]/i.test(w) ? 'an ' : 'a ') + w
export function list(a: string[]): string { return a.length < 2 ? a[0] || '' : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] }
/** The city's evening: a game day runs from five in the afternoon to one at night, so the clock always matches the light. */
export function evening(t: number): { h: number; m: number; text: string } {
  const min = 17 * 60 + ((t % 240) / 240) * 480, h = Math.floor(min / 60) % 24, m = Math.floor(min % 60)
  return { h, m, text: ((h + 11) % 12) + 1 + ':' + String(m - (m % 5)).padStart(2, '0') }
}
