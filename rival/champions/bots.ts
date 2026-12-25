// Rival moguls bred by the league. No dependencies; same numbers in Node and Safari (only + - * / and comparisons).
//   import data from './bots.json'; const boss = makeBot(data.bots.at(-1)); const action = boss.act(observe(state, side))
export interface BotData { key: string; name: string; style: string; inputs: number; hidden: number; weights: number[] }
export interface Bot { key: string; name: string; style: string; act(obs: ArrayLike<number>): number[] }
/** 184 observations in, 16 style numbers in -1..1 out. No memory: one bot object can serve any number of games. */
export function makeBot(b: BotData): Bot {
  const G = b.weights, NI = b.inputs, NH = b.hidden
  const c = (x: number) => (x === x ? (x < 0 ? 0 : x > 5 ? 5 : x) : 0) // the long game can go past what duels ever showed
  return { key: b.key, name: b.name, style: b.style, act(o) {
    const I: number[] = new Array(NI).fill(0), a: number[] = new Array(16), H: number[] = new Array(NH)
    for (let i = 0; i < 24 && i < NI; i++) I[i] = c(o[160 + i])
    const d = c(o[160]) * 9 // ten soft clocks over sixty days; after day 60 the last one stays on
    if (NI) for (let i = 0; i < 10; i++) { let x = d - i; if (x < 0) x = -x; I[24 + i] = i === 9 && d > 9 ? 1 : x < 1 ? 1 - x : 0 }
    for (let i = 34; i < NI; i++) I[i] = c(o[i - 34])
    let p = 16
    for (let j = 0; j < 16; j++) a[j] = G[j]
    for (let i = 0; i < NI; i++) { const x = I[i]; for (let j = 0; j < 16; j++) a[j] += x * G[p + j]; p += 16 }
    if (NH) {
      for (let k = 0; k < NH; k++) H[k] = G[p + k]
      p += NH
      for (let i = 0; i < NI; i++) { const x = I[i]; for (let k = 0; k < NH; k++) H[k] += x * G[p + k]; p += NH }
      for (let k = 0; k < NH; k++) { let x = H[k]; x = x / (1 + (x < 0 ? -x : x)); for (let j = 0; j < 16; j++) a[j] += x * G[p + j]; p += 16 }
    }
    for (let j = 0; j < 16; j++) a[j] = a[j] > 1 ? 1 : a[j] < -1 ? -1 : a[j]
    return a
  } }
}
