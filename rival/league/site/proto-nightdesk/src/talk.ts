// Commentary written from the match's own log: what happened, and why it matters to the score.
import type { LotView, CityView } from '../../view.ts';
export interface Frame { lots: LotView[]; net: number[]; earn: number[]; cash: number[]; debt: number[]; event: CityView['event']; news: CityView['news'] }
export interface Line { text: string; side: number; lot: number; tag: string }
const NAME = ['empty land', 'a shop', 'housing', 'a factory', 'a tower'], BARE = ['land', 'shop', 'housing block', 'factory', 'tower'];
const n0 = (n: number) => Math.round(n).toLocaleString('en-GB'); const RANK: Record<string, number> = { takeover: 9, boom: 8, blight: 8, outbid: 7, sell: 6, borrow: 5, campaign: 5, build: 3, upgrade: 2 };
export function story(F: Frame[], n: string[], turn: number, turnText: string): (Line | null)[] & { turnText: string } {
  const out: any = F.map(() => null); let lead = 0, leadSince = 0;
  F.forEach((f, d) => {
    const g = f.net[0] - f.net[1], total = f.net[0] + f.net[1]; const now = g > total * .004 ? 1 : g < -total * .004 ? -1 : lead; const count = [0, 1].map((s) => f.lots.filter((l) => l.owner === s).length); const flip = now !== lead && lead !== 0; const held = d - leadSince; if (now !== lead) { lead = now; leadSince = d; }
    const e = [...f.news].sort((a, b) => (RANK[b.kind] || 0) - (RANK[a.kind] || 0) || (d % 2 ? a.side - b.side : b.side - a.side))[0]; const up = lead > 0 ? 0 : 1;
    if (flip && (!e || (RANK[e.kind] || 0) < 7)) { out[d] = { side: up, lot: e && e.side === up ? e.lot : -1, tag: 'Takes the lead', text: held > 12 ? `${n[up]} goes in front. ${n[1 - up]} had led for ${held} days.` : `${n[up]} goes in front, ${n0(f.net[up])} to ${n0(f.net[1 - up])}.` }; return; }
    if (!e) return; const s = e.side, me = n[s], you = n[1 - s], l = f.lots[e.lot], v = (e.lot * 7 + d) % 3; let text = '', tag = '';
    if (e.kind === 'build') { tag = `New ${BARE[e.value]}`; text = [`${me} opens ${NAME[e.value]}. That makes ${count[s]} blocks to ${count[1 - s]}.`, `${NAME[e.value][0].toUpperCase() + NAME[e.value].slice(1)} for ${me}, on land where ${n0(l.people)} people live.`, count[s] > count[1 - s] ? `${me} builds again and holds more of the city, ${count[s]} blocks to ${count[1 - s]}.` : `${me} builds again. It still holds ${count[s] === count[1 - s] ? 'exactly as many blocks as' : 'fewer blocks than'} ${you}.`][v]; }
    else if (e.kind === 'upgrade') { tag = `Level ${e.value}`; const rich = f.earn[s] >= f.earn[1 - s]; text = [`${me} raises a ${BARE[l.type]} to level ${e.value}.`, `${me} upgrades to level ${e.value} and now takes in ${n0(f.earn[s])} a day.`, rich ? `Another upgrade for ${me}, already the bigger earner.` : `${me} upgrades, trying to catch ${you}'s income of ${n0(f.earn[1 - s])} a day.`][v]; }
    else if (e.kind === 'takeover') { tag = 'Takeover'; text = `${me} buys a ${BARE[l.type]} out from under ${you} for ${n0(e.value)}.`; }
    else if (e.kind === 'outbid') { tag = 'Wins the bid'; text = `Both wanted the same block. ${me} bid higher and gets it.`; } else if (e.kind === 'sell') { tag = `Sells ${NAME[e.value]}`; text = `${me} sells ${NAME[e.value]} to raise cash.`; }
    else if (e.kind === 'borrow') { text = `${me} borrows ${n0(e.value)}. Its debt is now ${n0(f.debt[s])}.`; } else if (e.kind === 'campaign') { text = `${me} starts an advertising campaign. Its shops pull in more people for eight days.`; }
    else if (e.kind === 'boom' || e.kind === 'blight') { const near = [0, 1].map((q) => f.lots.filter((x, i) => x.owner === q && Math.max(Math.abs((i & 7) - (e.lot & 7)), Math.abs((i >> 3) - (e.lot >> 3))) <= 2).length); const who = near[0] === near[1] ? '' : ` ${n[near[0] > near[1] ? 0 : 1]} has ${Math.max(...near)} blocks there, ${n[near[0] > near[1] ? 1 : 0]} has ${Math.min(...near)}.`; text = e.kind === 'boom' ? `A boom is forecast: custom will double in the marked area.${who}` : `Blight is forecast: most custom will vanish from the marked area.${who}`; }
    out[d] = { text, side: s, lot: ['borrow', 'campaign'].includes(e.kind) ? -1 : e.lot, tag };
  });
  const T = F[Math.min(turn, F.length - 1)], w = T.net[0] >= T.net[1] ? 0 : 1; const keeps = F.slice(turn).every((f) => (f.net[0] >= f.net[1] ? 0 : 1) === w); const g = Math.abs(T.net[0] - T.net[1]);
  out.turnText = turnText || (keeps ? `${n[w]} goes ${n0(g)} clear on day ${turn} and is never caught.` : `Day ${turn}: the lead swings to ${n[w]}, by ${n0(g)}.`); out[0] = { text: `One shop and ${n0(F[0].cash[0])} in cash each. ${F.length - 1} days to build the richer empire.`, side: -1, lot: -1, tag: '' }; return out;
}
