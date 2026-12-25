// Every word a character says, every name on a door, every headline. Pure text and pure functions: same state, same words.
import type { Game, Say, Report } from '../core/solo.ts'
import type { LogEntry } from '../core/engine.ts'
import { MOGULS } from '../core/solo.ts'
import { DISTRICTS } from '../core/map.ts'

const N = 120, DAY = 240

// ---------------------------------------------------------------- the cast
export interface Cast {
  id: string; name: string; epithet: string
  they: { sub: string; obj: string; pos: string; plural: boolean }
  story: string; builds: string
  accent: { hex: string; idea: string }
  portrait: { silhouette: string; hat: string; posture: string; prop: string }
}
const SHE = { sub: 'she', obj: 'her', pos: 'her', plural: false }, HE = { sub: 'he', obj: 'him', pos: 'his', plural: false }
const THEY = { sub: 'they', obj: 'them', pos: 'their', plural: true }, IT = { sub: 'it', obj: 'it', pos: 'its', plural: false }
export const CHAMPION = 7
/** The league may give the last opponent another name: call nameChampion once at start-up. */
export const CHAMPION_NAME = 'The Lodger'
export const CAST: Cast[] = [
  {
    id: 'pia', name: MOGULS[0].name, epithet: 'Who Fed the Harbour', they: SHE,
    story: 'She fed the docks through one window for forty years, and still lays Sunday places for three sons who sailed.',
    builds: 'Cafés, kept clean and calm. She never buys anyone out; she waits for them to get hungry.',
    accent: { hex: '#5E7F4B', idea: 'basil green on flour white' },
    portrait: { silhouette: 'Small and square as a stove, sleeves rolled past the elbow', hat: 'A headscarf knotted under the chin', posture: 'Leaning out of a lit serving window, chin first', prop: 'A ladle, held like a sceptre' },
  },
  {
    id: 'bruno', name: MOGULS[1].name, epithet: 'The Loudest Man on the River', they: HE,
    story: "His father’s foundry was sold while the old man slept, so Bruno has never owned anything quiet since.",
    builds: 'Workshops and markets, side by side and smoking. He does not calm trouble. He outshouts it.',
    accent: { hex: '#A4552F', idea: 'furnace rust and soot' },
    portrait: { silhouette: 'A barrel with shoulders, leather apron to the shins', hat: 'A flat cap scorched on one side', posture: 'Feet planted wide, head thrown back mid-shout', prop: 'A long-handled hammer worn as if it were a cane' },
  },
  {
    id: 'vale', name: MOGULS[2].name, epithet: 'The Show Goes On, and On', they: THEY,
    story: 'Hero and Leander were nine when a touring company left them here in a costume trunk; they have been waiting for applause ever since.',
    builds: 'Theatres and cafés, always huddled next to each other. They cannot bear to be apart.',
    accent: { hex: '#B66A7A', idea: 'faded stage rose and gilt' },
    portrait: { silhouette: 'Two tall thin figures in one enormous fur collar', hat: 'One top hat, shared, tipped between them', posture: 'Back to back, each looking at you over a shoulder', prop: 'A single opera glass on a ribbon, one eye each' },
  },
  {
    id: 'odile', name: MOGULS[3].name, epithet: 'Keeper of Every Key', they: SHE,
    story: 'She scrubbed the front stairs of the grandest hotel in the city beside her mother, and then she bought it, stairs first.',
    builds: 'Homes and hotels, aired daily, with money always left in the drawer.',
    accent: { hex: '#6FA097', idea: 'verdigris and starched linen' },
    portrait: { silhouette: 'Straight as a banister, high collar, narrow waist', hat: 'A small pillbox hat pinned dead level', posture: 'Hands folded, standing exactly in the middle of a doorway', prop: 'A great iron ring of keys at the hip' },
  },
  {
    id: 'cass', name: MOGULS[4].name, epithet: 'The Girl Next Door. All of Them', they: SHE,
    story: 'Eleven addresses in nine years, always leaving by night, and never a key of her own until she took one.',
    builds: 'Whatever fits beside whatever is yours. Then she makes an offer for yours.',
    accent: { hex: '#C23B36', idea: 'signal red on a black coat' },
    portrait: { silhouette: 'Lean, long coat flying, one boot already over the sill', hat: "A sailor’s cap pushed to the back of the head", posture: 'Halfway through a window, grinning at having been seen', prop: 'A string of mismatched door keys round the neck' },
  },
  {
    id: 'sable', name: MOGULS[5].name, epithet: 'The Long Shadow', they: HE,
    story: 'He hurried a building once and a man fell from it, and he has not hurried anything since.',
    builds: 'Towers, floor by floor, out of money that has been waiting for years.',
    accent: { hex: '#8E97A3', idea: 'graphite, rain on slate' },
    portrait: { silhouette: 'Immensely tall and narrow, coat to the ankles, like a tower in mourning', hat: 'A black homburg, brim hiding the eyes', posture: 'Perfectly still, seated, both hands on one knee', prop: 'A stopped pocket watch, open' },
  },
  {
    id: 'ida', name: MOGULS[6].name, epithet: 'Who Was Watching', they: SHE,
    story: 'She asked you for a job once, on your busiest day, and has filled a notebook with everything you did instead.',
    builds: 'Whatever you build, a little later and a little better.',
    accent: { hex: '#3E6A9E', idea: 'fountain-pen blue on squared paper' },
    portrait: { silhouette: 'Slight, in a coat cut like yours and a size too big', hat: "A newsgirl’s cap with a pencil through it", posture: 'Leaning forward over a railing, looking straight at you', prop: 'A swollen notebook held shut with string' },
  },
  {
    id: 'champion', name: CHAMPION_NAME, epithet: 'Who Learned the City Overnight', they: IT,
    story: 'It learned this city in one night by living in it many thousands of times, and every one of those cities stopped on day sixty.',
    builds: 'Whatever is right. It has tried everything else.',
    accent: { hex: '#C9DCE8', idea: 'mercury white, the light under a door' },
    portrait: { silhouette: 'A person-shaped gap in the dark, outlined by lit windows', hat: 'A plain felt hat held at the chest, as one does indoors', posture: 'Standing politely on the threshold, waiting to be asked in', prop: 'A small suitcase, never opened' },
  },
]
export function nameChampion(name: string): void { if (name) CAST[CHAMPION].name = name }
export const championName = (): string => CAST[CHAMPION].name
/** A mogul’s name as it reads inside a sentence ("the Vale Twins"). */
export const nameIn = (who: number): string => (CAST[who] ? CAST[who].name.replace(/^The /, 'the ') : '')
const possessive = (s: string) => s + (s.endsWith('s') ? '’' : '’s')

// ---------------------------------------------------------------- small tools
function hash(...xs: (number | string)[]): number {
  let h = 0x811c9dc5
  for (const x of xs) for (const c of String(x) + '|') h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12
  return h >>> 0
}
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const count = (n: number): string => WORDS[n] || String(n)
const SCALE = ['million', 'billion', 'trillion', 'quadrillion', 'quintillion', 'sextillion', 'septillion', 'octillion', 'nonillion', 'decillion']
/** Money the way the whole game reads it: "48.3 million". */
export function money(x: number): string {
  if (!(x > 0)) return '0'
  if (x < 999999.5) return String(Math.round(x)).replace(/\B(?=(\d{3})+$)/g, ',')
  let i = 0, y = x / 1e6
  while (y >= 999.95 && i < SCALE.length - 1) { y /= 1000; i++ }
  return y >= 1000 ? Math.floor(y) + ' ' + SCALE[i] : (y >= 100 ? y.toFixed(0) : y.toFixed(1).replace(/\.0$/, '')) + ' ' + SCALE[i]
}
const ONE = ['kiosk', 'row of homes', 'café', 'workshop', 'market', 'theatre', 'depot', 'hotel', 'tower']
const MANY = ['kiosks', 'homes', 'cafés', 'workshops', 'markets', 'theatres', 'depots', 'hotels', 'towers']
export const districtName = (d: number): string => (DISTRICTS[d] ? (d === 1 || d === 3 || d === 5 ? '' : 'the ') + DISTRICTS[d] : '')
const cap = (s: string) => s.replace(/(^|[.!?:]\s+)([a-z])/g, (_, a, b) => a + b.toUpperCase())
const dayAt = (t: number) => Math.floor(t / DAY)

// ---------------------------------------------------------------- names of places
const NICK = [
  // Harbour | Old Town | Station | Hillside
  'Gull Wall', 'the Long Jetty', 'Tar Alley', 'Bell Yard', 'Crooked Row', 'Candle Court', 'Signal Lane', 'the Goods Yard', 'Clinker Street', 'the Steep', 'Goat Stairs', 'Windmill Top',
  'Herring Steps', 'the Ropewalk', 'Anchor Passage', 'Old Wall Street', 'Saint Osk Street', 'Magpie Lane', 'Platform Row', 'the Clock Side', "Porter’s Turn", 'Larkspur Rise', 'the Switchback', 'Kite Field',
  'Lobster Quay', 'the Old Slip', 'Net Loft Corner', 'the Dry Fountain', 'Needle Street', "Monk’s Elbow", 'Lost Luggage Lane', 'Station Front', "Cabman’s Rest", 'Terrace Nine', 'Dovecote Walk', 'the Lookout',
  "Pilot’s Row", 'Barnacle Court', 'Customs Corner', "Cooper’s Cut", 'Thimble Square', 'the Narrows', 'Telegraph Street', "Whistle End", 'the Underpass', 'Orchard Bend', 'Quarry Road', 'Laundry Hill',
  'Mudlark Stairs', 'Salt Bridge Head', 'Eel Wharf', 'Fishwife Stairs', 'Old Bridge Head', 'Swan Landing', 'Coal Wharf', 'Iron Bridge Head', 'Crane Street', 'Willow Stairs', 'Lantern Bridge Head', 'Heron Point',
  // Mills | Market Cross | Gardens | Lights
  'Indigo Lane', 'Salt Bridge Foot', 'the Millrace', 'Barge Walk', 'Old Bridge Foot', "Ferryman’s Bench", 'the Boathouse', 'Iron Bridge Foot', 'Reed Walk', 'Mirror Quay', 'Lantern Bridge Foot', 'Moth Street',
  'Bobbin Street', 'Chimney Row', 'Flywheel Yard', 'Onion Row', 'the Buttermarket', 'Haggle Street', 'Glasshouse Walk', 'the Bandstand', 'Peacock Gate', 'Stage Door Lane', 'Velvet Street', 'Matinee Row',
  'Shuttle Lane', 'Foundry Gate', 'Soot Corner', 'Scales Corner', 'the Stone Cross', 'Spice Passage', 'the Rose Walk', 'Sundial Court', 'Beehive Lane', 'Ticket Street', 'Limelight Corner', 'Sequin Alley',
  'Loom Street', 'the Old Kiln', "Tinker’s Rise", 'Cheese Street', 'Goose Green', 'Penny Arcade', 'the Maze', 'Picnic Hill', 'Fig Court', 'Poster Wall', 'Curtain Street', 'Encore Place',
  'Cinder Path', 'Clog Street', 'the Last Furnace', 'Barrow Lane', 'Plum Street', 'Crate Yard', 'Statue Walk', 'the Long Pond', 'Ivy Close', 'Midnight Row', 'Paper Moon Street', 'the Far Lamps',
]
/** What people call the corner, whoever owns it. Reads inside a sentence: "the Long Jetty". */
export const plotNickname = (plot: number): string => NICK[plot] || 'the far end of town'

const FIRST = [
  ["Tobb’s", "Little Ada’s", "Uncle Fenn’s", "Marguerite’s", 'The Early', 'The Corner', "Old Pell’s", 'Two Sisters’', 'The Half-Past', 'The Lucky', "Zuri’s", "Hasko’s"],
  ['Larkspur', 'Marigold', 'Quince', 'Sparrow', 'Candlewick', 'Seven Chimneys', 'Ropemaker', 'Plum Tree', 'Good Neighbour', 'Bluebottle', 'Washday', 'Long Stay'],
  ['The Copper', 'The Second', 'The Patient', 'The Blue', 'The Sleepless', 'The Borrowed', 'The Honest', 'The Crooked', 'The Late', 'The Velvet', 'The Runaway', 'The Quiet'],
  ['Harrow', 'Pell', 'Osk', 'Brindle', 'Tamsen', 'Ferro', 'Varga', 'Hobbin', 'Mirza', 'Dunmore', 'Abara', 'Thimblewick'],
  ['Lantern', 'Goose', 'Friday', 'Saltfish', 'Penny', 'Rainy Day', 'Copper', 'Nightingale', 'Cartwheel', 'Tuppence', 'Sunday Best', 'Pomegranate'],
  ['The Gilded', 'The Little', 'The Grand', 'The Paper', 'The Other', 'The Weeping', 'The Midnight', 'The Golden', 'The Velvet', 'The Impossible', 'The Royal', 'The Last'],
  ['Blackwater', 'Long Road', 'Tortoise', 'Iron Mule', 'Seven Carts', 'Early Bird', 'Two Rivers', 'Steady Hand', 'Packhorse', 'Kettle Lane', 'Stormproof', 'Half-Moon'],
  ['Hotel', 'Grand Hotel', 'The New', 'The Old', 'Pension', 'Maison', 'Villa', 'The Royal', 'Casa', 'The Little'],
  ['Albatross', 'Skylark', 'High Noon', 'Cloudberry', 'Ninth Hour', 'Tall Story', 'Weathervane', 'Colossus', 'Daybreak', 'Far Horizon', 'Thunderhead', 'Kestrel'],
]
const SECOND = [
  ['Papers', 'Matches', 'News', 'Stamps', 'Chestnuts', 'Window', 'Hatch', 'Sherbet', 'Pretzels', 'Umbrellas', 'Lemonade'],
  ['House', 'Buildings', 'Court', 'Rooms', 'Terrace', 'Stairs', 'Lodgings', 'Mansions', 'Cottages', 'Chambers', 'Landing'],
  ['Spoon', 'Cup', 'Kettle', 'Saucer', 'Sparrow', 'Table', 'Crumb', 'Fig', 'Moon', 'Teapot', 'Accordion'],
  ['& Daughters', '& Sons', 'Ironworks', 'Clockworks', 'Glass', 'Boilers', 'Bellfoundry', '& Nephew', 'Instruments', 'Brassworks', 'Barrels'],
  ['Market', 'Arcade', 'Hall', 'Exchange', 'Stalls', 'Bazaar', 'Emporium', 'Barrows', 'Galleries', 'Pantry', 'Tables'],
  ['Nightingale', 'Comet', 'Orpheum', 'Palace', 'Moth', 'Alhambra', 'Swan', 'Mask', 'Lyric', 'Elephant', 'Curtain'],
  ['Depot', 'Storehouse', 'Carriers', 'Warehouse', 'Cartage', 'Haulage', 'Sheds', 'Yard', 'Vaults', 'Stables', 'Sidings'],
  ['Magnolia', 'Esperanza', 'Belvedere', 'Miramar', 'Paloma', 'Solitaire', 'Valentina', 'Mirabel', 'Halcyon', 'Serafina', 'Corsair', 'Lorelei', 'Wisteria'],
  ['Tower', 'Building', 'Heights', 'Spire', 'House', 'Point', 'Pile', 'Summit', 'Block', 'Column', 'Place'],
]
const STEPS = [17, 19, 23, 29, 31, 37, 41, 43, 47, 53]
/** The name over the door. The same city, plot and trade always give the same name, and no two places of a trade share one. */
export function placeName(g: Game | number, plot: number, type: number): string {
  const seed = typeof g === 'number' ? g : g.s.seed, a = FIRST[type], b = SECOND[type]
  if (!a || !b) return cap(plotNickname(plot))
  const h = hash(seed, type, 'door'), M = a.length * b.length, i = (plot * STEPS[h % STEPS.length] + (h >>> 8)) % M
  return a[i % a.length] + ' ' + b[Math.floor(i / a.length)]
}

// ---------------------------------------------------------------- what the city looks like just now
interface Facts { own: number; his: number; top: number; same: boolean; work: number; lead: number[]; best: number; hisBest: number; angry: number; lonely: number; bestDis: number; hisDis: number; empty: number }
const typeAt = (g: Game, p: number): number => (p >= 0 && p < N ? (g.s.ty[p] >= 0 ? g.s.ty[p] : g.s.ty2[p]) : -1)
function look(g: Game): Facts {
  const s = g.s, ty = new Array(9).fill(0), d0 = new Array(8).fill(0), d1 = new Array(8).fill(0)
  const f: Facts = { own: 0, his: 0, top: -1, same: false, work: 0, lead: [0, 0], best: -1, hisBest: -1, angry: -1, lonely: -1, bestDis: 0, hisDis: 0, empty: 0 }
  for (let p = 0; p < N; p++) {
    const o = s.own[p], k = typeAt(g, p), d = s.map.dis[p]
    if (o < 0) { f.empty++; continue }
    if (o === 1) { f.his++; d1[d] += s.rate[p]; if (k >= 0 && (f.hisBest < 0 || s.rate[p] > s.rate[f.hisBest])) f.hisBest = p; continue }
    f.own++; d0[d] += s.rate[p]
    if (k >= 0) { ty[k]++; if (f.best < 0 || s.rate[p] > s.rate[f.best]) f.best = p }
    if (s.trb[p] >= 10 && (f.angry < 0 || s.trb[p] > s.trb[f.angry])) f.angry = p
    if (s.t - s.vis[p] >= DAY && (f.lonely < 0 || s.vis[p] < s.vis[f.lonely])) f.lonely = p
  }
  for (let k = 0; k < 9; k++) if (ty[k] && (f.top < 0 || ty[k] > ty[f.top])) f.top = k
  for (let d = 0; d < 8; d++) { if (d0[d] > d1[d]) f.lead[0]++; else if (d1[d] > d0[d]) f.lead[1]++; if (d0[d] > d0[f.bestDis]) f.bestDis = d; if (d1[d] > d1[f.hisDis]) f.hisDis = d }
  f.work = ty[3]; f.same = f.own >= 6 && f.top >= 0 && ty[f.top] / f.own >= 0.45
  return f
}
type Tokens = Record<string, string | undefined>
type Test = (name: string) => boolean
/** Lines may begin "?test|". A line whose test fails, or that names something the city lacks, is passed over. */
function fill(line: string, tk: Tokens, test: Test): string | null {
  if (line[0] === '?') { const i = line.indexOf('|'); if (!test(line.slice(1, i))) return null; line = line.slice(i + 1) }
  let ok = true
  const out = line.replace(/\{(\w+)\}/g, (_, k) => { const v = tk[k]; if (!v) ok = false; return v || '' })
  return ok ? cap(out) : null
}
const LONG = 98
function pick(pool: string[] | undefined, h: number, tk: Tokens, test: Test): string {
  if (!pool || !pool.length) return ''
  let spare = ''
  for (let i = 0; i < pool.length; i++) { const x = fill(pool[(h + i) % pool.length], tk, test); if (x) { if (x.length <= LONG) return x; if (!spare || x.length < spare.length) spare = x } }
  return spare
}
function cityTokens(g: Game, f: Facts): Tokens {
  const s = g.s, at = (p: number) => (p >= 0 ? placeName(g, p, typeAt(g, p)) : undefined)
  return {
    own: f.own >= 3 ? count(f.own) : undefined, his: f.his >= 3 ? count(f.his) : undefined, top: f.top >= 0 ? MANY[f.top] : undefined,
    best: at(f.best), hisbest: at(f.hisBest), angry: f.angry >= 0 ? plotNickname(f.angry) : undefined, lonely: f.lonely >= 0 ? plotNickname(f.lonely) : undefined,
    bestdis: districtName(f.bestDis), hisdis: districtName(f.hisDis), crowd: s.crowd >= 0 ? districtName(s.crowd) : undefined, festival: s.festival >= 0 ? districtName(s.festival) : undefined,
    landmark: s.landmark >= 0 ? placeName(g, s.landmark, typeAt(g, s.landmark)) : undefined, day: String(dayAt(s.t)),
  }
}
function tester(g: Game, f: Facts, prev = -1): Test {
  return n => n === 'lead' ? f.lead[0] > f.lead[1] : n === 'behind' ? f.lead[1] > f.lead[0] : n === 'night' ? g.s.night && g.s.phase === 1 : n === 'same' ? f.same
    : n === 'nowork' ? f.work === 0 : n === 'rails' ? (g.s.mapX.rails || []).some(r => r.length > 1) : n.startsWith('prev=') ? prev >= 0 && CAST[prev].id === n.slice(5) : false
}

// ---------------------------------------------------------------- what they say
// {plot} corner, {place} name over the door, {n} districts led, {type(s)} {dis} what beat the last mogul and where, {prev} who that was,
// {burnt} the corner that burned, {price} the offer. m0 m1 m2: you out-earned, bought out, or outlasted {prev}. again: the same rival, returning.
type Lines = Record<string, string[]>
const SAID: Lines[] = [
  { // ---- Nonna Pia
    arrive: [
      "So you’re the one with the kiosk. You look thin. Sit. I’m opening a café across the river.",
      'Nonna Pia. I fed this harbour before you had teeth. Now I feed the rest of it.',
      'I brought soup. The soup is a gift. The street is a competition.',
    ],
    again: ["I sat down for five days. Horrible. I’m back, and I’ve tasted your {types}.", "You thought I’d retire? And do what, rest? Move over."],
    m0: ['You out-earned {prev}. Did you eat, at least, while you did it?', '{prev} lost to {types}. Nobody ever lost to a good breakfast.'],
    m1: ['You bought {prev} out, door by door. My door has a bell on it. I hear everything.', 'You take things from people. We will discuss that over lunch.'],
    m2: ["{prev} let the pots burn. I don’t let pots burn.", 'You watched {prev} go up in smoke. Shame on you both. Sit.'],
    defeat: [
      'Five districts, and me with the soup still on. Take the ladle, little one. I was tired.',
      'You win. Eat something. Winning on an empty stomach makes people cruel.',
      'My boys left me a café and a view of the water. You may have the café.',
    ],
    toll: ['Five districts sit at my table. One coin in ten goes in my apron. Family rates.', 'A tenth of your day, please. Nonna has a great many mouths.'],
    'you-gain': [
      '{n} districts? In those shoes?',
      '{n} districts, and you still have not washed a cup. I see you.',
      'They were saying your name in my queue. {n} districts! I burned the onions.',
      'Good. {n} districts. Now carry them. That is the part nobody teaches.',
      'My own cousin eats on your side now. {n} districts, and my own cousin.',
    ],
    'he-gains': [
      "{n} districts at my table. Pull up a chair. There’s always one empty.",
      'You know how I got {n} districts? More water in the soup, and another chair.',
      "People go where somebody asks if they’ve eaten. {n} districts, just from asking.",
      "{n} districts. Don’t sulk, you’ll curdle the milk.",
    ],
    'he-took': [
      'I took {plot}. The cups were dirty and nobody was crying over it.',
      '{plot} is mine. I paid properly. I also washed the windows.',
      "Somebody left {plot} alone all day. You don’t leave things alone. I would know.",
      "I’ve kept the name, {place}. I’ve changed the coffee.",
    ],
    'you-took': [
      'You took {plot}. My good pan is still in there. I want the pan.',
      "{plot}! I had a boy sleeping upstairs. Keep him on. He’s honest.",
      "You paid well for {plot}. That isn’t the same as asking.",
      "Fine. Take {plot}. There’s a draught by one of the doors. I won’t say which.",
    ],
    'your-fire': [
      "I saw smoke at {burnt}. Are you hurt? No? Then you’re an idiot.",
      "{burnt} burned. I’ve sent bread. Don’t thank me. Sweep.",
      'Trouble starts small, like a pot. You stood and watched {burnt} boil over.',
      'I smelled smoke on your side. Nobody gets supper until it is out.',
    ],
    'his-fire': [
      '{burnt}, gone. Forty years of careful, and one bad Thursday.',
      "Don’t send flowers to {burnt}. Send a mop.",
      'It was only a kitchen. The recipes live in my head, and my head is fine.',
      'Go on, laugh. Then help me carry the tables out.',
    ],
    'he-bids': [
      "I’ve made an offer for {plot}. Go and see it, at least. It misses you.",
      '{price} for {plot}, by tomorrow. Unless somebody remembers to love it.',
      'Tomorrow I buy {plot}. Today you could still sweep it.',
      "They tell me nobody visits {plot}. I know that feeling. I’ve made an offer.",
    ],
    sold: ['{plot}, sold, at three times the cost. Nonna is not sentimental about bricks.', 'You overpaid for {plot}. I left a cake in the oven there. Now we are even.'],
    era: ["They’ve dug up my street. Fine. I’ve made lunch for the diggers.", 'New age, same stomachs. I will be along.'],
    lamp: ['Have you seen the lamp at {plot}? Nobody lights it. Every night it is lit.', 'My grandmother said the lamp at {plot} wants company. All different company.'],
    square: ['So the lamp only wanted neighbours. {plot} is a square now. People are dancing on it.', 'A square, at {plot}! Put benches. Old women remember who put benches.'],
    tunnel: ['There is a way under the river at {plot}. I used to hide there from my mother.', 'A tunnel, at {plot}. A hundred crossings, and the ground gave up arguing.'],
  },
  { // ---- Bruno Kladd
    arrive: [
      "BRUNO KLADD. I make boilers. Also noise. You’ll have both by Friday.",
      "You sell papers? I made the press they’re printed on. We’ll get along badly.",
      "Come over the river and put your hand on my wall. Warm, eh? That’s work, that is.",
    ],
    again: ["Me again! I’ve straightened the chimney and had a good look at your {types}.", 'You thought I was finished? I was reloading the furnace.', "Five days off. I tried fishing. The fish left. Let’s go again."],
    m0: ['You out-earned {prev} with {types}. Now try out-earning a furnace.', "{prev} lost in {dis}, counting coins. I don’t count. I weigh.", '?prev=pia|{prev} fed me when I had nothing. So this is not personal. It is slightly personal.'],
    m1: ["You bought {prev} out, place by place. Buy mine. They bite.", 'I heard how you took {prev} apart, door by door. My doors are iron.'],
    m2: ['{prev} caught fire and you stood there. Mine catch fire every week. Bring a chair.', "You won by letting {prev} burn? Won’t work on me. I’m already on fire."],
    defeat: [
      "My dad’s foundry got sold while he slept. Me, I was awake for mine. That’s better.",
      'Beaten by {types}. {types}! Tell people it was something heavier.',
      "All right. Fire’s out. Come by, I’ll show you how to bank a furnace for winter.",
    ],
    toll: ['Five districts run on my steam. One coin in ten, for the coal.', "I’m charging you a tenth. Call it a noise fee. For the noise I make."],
    'you-gain': [
      '{n} districts? I only turned round to pick up a hammer!',
      "{n} districts to you. I’ve dropped an anvil about it. On purpose.",
      'You do it so quietly. {n} districts! Shout next time, give a man a chance.',
      "{n} districts. I’m not angry. This is my ordinary voice.",
    ],
    'he-gains': [
      "{n} districts! Hear that? That’s money hitting a bucket.",
      "{n} of the eight. I’ve ordered a bigger whistle.",
      "{n} districts smell of my coal now. You’ll get used to it. I did.",
      'I put up one chimney and a street grew round it. {n} districts. Easy as iron.',
    ],
    'he-took': [
      '{plot} is mine. I tested the floor by jumping on it.',
      "Took {plot}. You’d let it go quiet. I can’t stand quiet.",
      'I bought {plot}. Cash. Loud. On the table.',
      '{place} is a Kladd place now. First thing we did was take the doors off.',
    ],
    'you-took': [
      "You took {plot}? I’d only just got it properly dirty!",
      "{plot}! There’s a lathe in there called Margit. Oil her. Mondays.",
      "Fair money for {plot}. I’ve kicked a bucket about it and now I’m fine.",
      'Have {plot}. The roof leaks, the boiler swears, and I miss it already.',
    ],
    'your-fire': [
      'Fire at {burnt}! Welcome to the trade.',
      "{burnt} went up. Lovely colour. You’ll want sand, not water.",
      'Places are like boilers. Somebody has to listen to them. Nobody listened to {burnt}.',
      'I saw your smoke from here. Straight up, good draught. Sorry, though.',
    ],
    'his-fire': [
      "That’s not a fire at {burnt}. That’s Tuesday.",
      '{burnt} burned down a bit. The important bit is still angry.',
      "I don’t calm places. They calm themselves, or they fall on you.",
      "Put it out? It’ll stop when it’s had enough to eat.",
    ],
    'he-bids': [
      "I’m buying {plot} tomorrow. I’ve brought a hammer to measure it.",
      "{price} says {plot} is mine by morning. I’ve already whistled in it.",
      '{plot} is gathering dust. Tomorrow I gather {plot}.',
      "Offer’s in on {plot}. You want it? Go and stand in it.",
    ],
    sold: ['Three times the price, for {plot}? Take it, quick, before I laugh.', "Sold, {plot}. Don’t clean anything. The dirt’s holding it up."],
    era: ["They’re digging! With MY shovels! At last, a city that looks like work.", "New foundations. I’ll bring the iron. You bring the arguing."],
    lamp: ["There’s a lamp at {plot} nobody can buy. I offered it a boiler. Nothing.", 'I leaned a ladder on the lamp at {plot}. By morning, no ladder. Good lamp.'],
    square: ["All sorts of trades round that lamp, and now it’s a square! I’d have used more iron.", 'People are sitting down at {plot}. In the daytime. On purpose.'],
    tunnel: ["A tunnel, at {plot}! Miners' work. Whoever dug it was left-handed.", 'Your runners crossed so often they fell through the floor at {plot}. Into a tunnel! Luck!'],
  },
  { // ---- The Vale Twins
    arrive: [
      "We’re the Vales. One of us adores your street. The other has already cast it.",
      "Good evening! Don’t get up. We’ve taken the far bank, for the acoustics.",
      'Hero does the sums. Leander does the weeping. We open on Thursday.',
    ],
    again: ["An encore! You didn’t call for one, but we heard it anyway.", "We’ve rewritten the second act. Your {types} do not come out of it well.", 'We said goodbye beautifully, and then we thought, why waste it? Hello.'],
    m0: ['{prev} lost to {types}, in {dis}. We wept. Then we booked seats for you.', 'You out-earned {prev}. Very moving. But nobody ever applauded a ledger.', '?prev=bruno|{prev} sent us a wreath made of pipe. He says you fight quietly. We never do.'],
    m1: ['You bought {prev} out, scene by scene. We only play to a full house, darling.', "Taking {prevs} doors one by one! We do love a burglary in three acts."],
    m2: ['{prev} burned, and you let the curtain fall. Cold. We took notes.', 'You let {prev} go up in smoke. We keep buckets in the wings now.'],
    defeat: [
      "We came to this city in a costume trunk. We’ll leave by the front door, thank you.",
      'Curtain. Bow with us. It is rude to just stand there winning.',
      'Beaten by {types}. Leander wants it on the poster. Hero wants it smaller.',
    ],
    toll: ["Five full houses, so there’s a booking fee. A tenth. It’s printed very small.", 'One coin in ten, for the pleasure of our being everywhere.'],
    'you-gain': [
      '{n} districts! Who wrote this? We want the writer found.',
      "You’re upstaging us in {n} districts. It’s vulgar. Do tell us how.",
      "{n} districts, and you didn’t even bow. Leander is lying down.",
      'The critics give you {n} districts. We say it was the lighting.',
      "You have {n} districts and no understudy. We only mention it.",
    ],
    'he-gains': [
      "{n} districts, on their feet. We asked them to sit. They wouldn’t.",
      "{n} districts. Listen. No, listen. That’s a queue.",
      "We’ve opened next door to ourselves again. {n} districts. We’re wonderful neighbours.",
      '{n} districts, and not a dry eye. Some of that is the roof.',
    ],
    'he-took': [
      "We’ve taken {plot}. It was being wasted on daylight.",
      '{plot} needed a second act. You had gone home at the interval.',
      '{place} is ours. We cried at the signing. We cry at most things.',
      "Thank you for {plot}. There’s a balcony where your stockroom was.",
    ],
    'you-took': [
      'You took {plot}! That was where we kept the thunder.',
      '{plot}, gone, in the middle of a matinee. Hero went on reciting.',
      'Paid in full, for {plot}. How brutal. How professional.',
      'Keep {plot}. The trapdoor sticks, and the ghost is called Vincent.',
    ],
    'your-fire': [
      '{burnt}, in flames! And they say you have no sense of theatre.',
      'We watched {burnt} from the balcony. Slow opening. Very strong finish.',
      'A fire at {burnt}. Hero sent buckets, Leander sent a poem. Use the buckets first.',
      'One has to calm a house before it turns. Nobody so much as shushed yours.',
    ],
    'his-fire': [
      '{burnt} burned. The show did not stop. The show should perhaps have stopped.',
      "Real smoke, at {burnt}! We’ve been paying for the pretend kind for years.",
      'We lost {burnt}. Nobody hurt. One wig.',
      "Yes, everybody saw. It’s the best house we’ve had all month.",
    ],
    'he-bids': [
      "We’re auditioning {plot} tomorrow. It doesn’t know yet. Shh.",
      '{price} for {plot}, by curtain tomorrow. Unless its leading player turns up.',
      '{plot} looks so lonely. Tomorrow it joins a company.',
      "We’ve sent {plot} some flowers and an offer. The flowers are from Leander.",
    ],
    sold: ["Three times over, for {plot}! We’d have swapped it for one good review.", '{plot} is yours. Treat it like a star. Feed it late and never mention its age.'],
    era: [
      "They’re digging up the whole stage! We’ve waited years for a proper trapdoor.",
      "Railways, under the street. Leander says it’s a metaphor. Hero says it’s a queue.",
      'Everything down to the foundations. We do love a bare stage. See you Thursday.',
    ],
    lamp: ['A lit lamp and an empty stage, at {plot}. We stood under it for an hour. Bliss.', 'Nobody will sell us {plot}. We think the lamp is waiting for a cast. A mixed one.'],
    square: ['{plot} is a square, and people sing there for nothing. Nothing! Stop them.', 'You gave that lamp an ensemble, and it gave you a square. We are ill with envy.'],
    tunnel: ['An understage passage, at {plot}! We dreamed of one. You got it by walking.', "There’s a tunnel at {plot}. Leander went in singing. We can still hear him."],
  },
  { // ---- Odile Marchetti
    arrive: [
      'Odile Marchetti. I scrubbed the stairs of the best hotel in this city. I own the stairs now.',
      "Good morning. I’ve taken rooms across the river. All of them.",
      "You keep your places nicely. I noticed two things. I’ll mention them when it hurts.",
    ],
    again: ["I’ve had the linen changed and your {types} studied. Shall we begin again?", 'Welcome back to me. Your usual table, I think. The one in the draught.', "I left without my umbrella. One does come back for one’s umbrella."],
    m0: ['You out-earned {prev} with {types}. Loud work. I shall be winning in slippers.', '{prev} checked out of {dis} owing you everything. I always settle in advance.', '?prev=vale|{prev} wept in my lobby for three days. I had to have the rug replaced.'],
    m1: ['You bought {prev} out, room by room. I count my keys every night.', 'I know how you took {prevs} doors. Mine have a night porter.'],
    m2: ['{prev} let places burn, and you let it happen. I air my rooms daily.', "Smoke finished {prev}. I’ve never had so much as a scorched pillowcase."],
    defeat: [
      'My mother washed those steps on her knees. You may walk on them. Slowly.',
      "I’ve left the keys at the desk, labelled. I’d like it noted that they were labelled.",
      'Beaten by {types}, in {dis}. I shall send you a towel with my initials on it.',
    ],
    toll: ['Five districts are my guests. There is a service charge of one in ten.', 'A tenth of your day has been added to the bill. The flowers were extra.'],
    'you-gain': [
      '{n} districts. Congratulations. Your left cuff has ink on it.',
      '{n} districts prefer you. I asked them why. Politely. Twice.',
      'You are in {n} districts now. Do wipe your feet in at least one of them.',
      "{n} districts have moved to your side. They’ll be back for the hot water.",
    ],
    'he-gains': [
      '{n} districts, turned down for the night, with a chocolate on each pillow.',
      '{n} districts sleep in my beds. One hears such useful things through a door.',
      "I don’t conquer districts. I asked {n} of them how they slept.",
      "{n} districts. You’d be amazed what people forgive for hot water.",
    ],
    'he-took': [
      '{plot} is mine. I found it unmade.',
      "I’ve taken {plot}. Your things are at the desk, in a box, folded.",
      'Nobody had looked in on {plot}. In my trade we call that a vacancy.',
      '{place} will keep its name. Little else. The curtains were a cry for help.',
    ],
    'you-took': [
      "You’ve taken {plot}. The third stair creaks. It always told me who was home.",
      "{plot} is yours. I’ve left a list. It’s eleven pages. Don’t skip to the end.",
      "You paid for {plot} in full and didn’t haggle. Somebody raised you.",
      'I shall miss {plot}. I shall not say so again.',
    ],
    'your-fire': [
      '{burnt} is on fire. I mention it in case nobody else had the manners.',
      'A house tells you for days before it burns. {burnt} told everyone but you.',
      "I’ve sent blankets to {burnt}. I should like the blankets back.",
      'My guests could smell your smoke from the terrace. I told them it was a barbecue.',
    ],
    'his-fire': [
      'A fire. In my house. At {burnt}. I shall be speaking to everyone.',
      '{burnt} had a small incident. I am not flushed. It is the heat.',
      'Nobody woke the guests at {burnt}, so I did. Every door. By name.',
      'You saw that, did you. Then you also saw how quickly it was tidied.',
    ],
    'he-bids': [
      "I’ve put in for {plot}. Do look in today, if you’re fond of it.",
      "{price} for {plot}, first thing tomorrow. I’d like it swept.",
      'I left my card at {plot}. The dust was deep enough to write in.',
      'Tomorrow {plot} gets clean sheets and a new owner. Unless you go home to it tonight.',
    ],
    sold: ["{plot}, at three times its cost. I’ve left you the good umbrella stand.", "Sold. Be kind to {plot}. It’s used to being asked how it slept."],
    era: ['The whole city, down to the bare boards. For once somebody else is doing the floors.', "A new age. I’ve ordered new keys. I expect you’ve ordered new excuses."],
    lamp: ['Someone lights the lamp at {plot} every night. I have checked. It is no one.', 'I made an offer for {plot}. City Hall says it belongs to the lamp. The lamp!'],
    square: ["{plot} is a square. I’d have liked to be asked. I’d have said yes.", "The lamp only wanted varied company. Don’t we all. It’s a lovely square."],
    tunnel: ["There’s a passage under the river at {plot}. The maids always knew. Nobody asked them.", 'So that is where the wine was going. A tunnel. At {plot}.'],
  },
  { // ---- Cass Orlov
    arrive: [
      "Cass Orlov. Love what you’ve done with the place. Which one should I take first?",
      'Eleven addresses in nine years, and never a key. So now I collect doors.',
      "Hi. I’ve moved in next door. To all of it.",
    ],
    again: ["Miss me? I’ve been sleeping behind your {types}. Good dry wall.", 'Round two. I know where you keep the spare key now.'],
    m0: ["You out-earned {prev}? Cute. I don’t out-earn people. I move in.", '{prev} sat in {dis}, counting. You counted faster. I was in the attic, measuring.', "?prev=odile|{prev} had a night porter. He’s mine now. He says you don’t sleep."],
    m1: ['You took {prev} apart, door by door. Finally. Someone who speaks my language.', "Stealing {prevs} places! I’m not even cross. I’m taking notes. And your {types}."],
    m2: ["{prev} got sloppy and burned. I don’t get sloppy. I get next door.", 'So you wait for people to slip, like {prev} did. Me too. This will be awkward.'],
    defeat: [
      "Huh. So that’s what it looks like when somebody stays put.",
      "Want to know the stupid part? I was going to keep {dis}. I’d bought curtains.",
      "Fine. You win. I’m keeping one key. No, I won’t say which.",
    ],
    toll: ["Five districts, so I’m skimming a tenth. You’d do it. Look at you, thinking about it.", 'One in ten of yours is mine now. Think of it as us living together.'],
    'you-gain': [
      "{n} districts? Okay. Okay! Now you’re worth robbing.",
      '{n} districts. Look at you. All those doors, and only two eyes.',
      'You got {n} districts. I got one of your windows open. Good day all round.',
      "{n} of eight. Enjoy it fast. That’s how I’d do it.",
    ],
    'he-gains': [
      '{n} districts. I started with a stairwell.',
      "{n}! I’m on your left, I’m on your right, I’m borrowing sugar.",
      '{n} districts, and I still sleep with my boots on. Habit.',
      'You build a nice street, I move in beside it. {n} districts. Thanks for the street.',
    ],
    'he-took': [
      '{plot}! Mine! It was just sitting there with its little lights on.',
      'I took {plot}. Paid half again what you spent. A thief with receipts, me.',
      "Did you look in on {plot} today? No? I did. Twice.",
      'Got {place}. Kept the sign, changed the locks. Always the locks first.',
      'You wanted {plot} back there on its own? In this neighbourhood? With me in it?',
    ],
    'you-took': [
      "You took {plot}. From ME. I’m furious. Hang on. No, I’m proud of you.",
      "{plot}? I’d only just got the hot water working!",
      "Okay, {plot} is yours. That blanket under the stairs is mine. Leave it there.",
      'I looked away from {plot} for one day. I know. I KNOW.',
    ],
    'your-fire': [
      '{burnt} is burning, neighbour. I noticed before you did. I always will.',
      "Fire at {burnt}! Wasn’t me. I only ruin people on paper.",
      "I’d help with {burnt}, but I’d come out owning it.",
      'Angry places are the easy ones to take. Yours just caught fire. Just saying.',
    ],
    'his-fire': [
      "{burnt} went up. It’s fine. I’ve lost better homes on a Monday.",
      "Don’t look at {burnt}. Look over here. Look at this lovely offer.",
      "Everyone out of {burnt}? Count again. Everyone? Okay. Then it’s only bricks.",
      "I grab things too fast to check the wiring. There. You’ve found my flaw.",
    ],
    'he-bids': [
      '{plot}. Tomorrow. {price}. You have one day to prove you love it.',
      'Count the neighbours round {plot}. More mine than yours. See you tomorrow.',
      "Offer’s in on {plot}. Run over there. Sweep. Look busy. I’ll wait.",
      "Guess which one I want. Go on. It’s {plot}. You never visit {plot}.",
    ],
    sold: ["Three times what I paid for {plot}! I’d have sold you the stairs separately.", 'Take {plot}. I get itchy when I own a place too long.'],
    era: [
      'Two cities on one set of doors, day and night. Twice the locks. I could cry.',
      'Everything changes its face at dusk now? Somebody built an age just for me.',
      "New dark, same you. I’ll be round after sunset.",
    ],
    lamp: ["Nobody owns {plot}. It’s a lamp and no door. I can’t rob a place with no door.", 'I slept under the lamp at {plot} once. Best rent I never paid.'],
    square: ["{plot} is a square? For anyone? So nobody can throw anybody out?", "All sorts, living round one lamp. That’s how I grew up. Good square."],
    tunnel: ['You found the tunnel at {plot}. Damn. My good coat is in there.', "A hundred river crossings! Your poor runners. The tunnel’s been at {plot} the whole time."],
  },
  { // ---- Mr. Sable
    arrive: [
      'Good evening. I am Mr. Sable. There is no hurry. There never is.',
      'I have bought a quiet plot and a very long pencil. Do carry on.',
      'You will notice me on the skyline in time. People notice me in time.',
    ],
    again: ['I said there was no hurry. I took five days. I read about your {types}.', 'You may have taken my absence for an ending. People do.', 'I went to the country. It was all very low. I have come back.'],
    m0: ['You out-earned {prev}. So does a savings book, given a chair and a window.', '{prev} ran all over {dis}, and you ran faster. I intend to sit.', '?prev=cass|{prev} sent me a key, with a note: good luck. I have had it framed.'],
    m1: ["You took {prevs} places, one by one. I lock up at six. I check at seven.", 'I read how you bought {prev} out. Brisk. I found it tiring to read.'],
    m2: ['{prev} burned while you waited. Patience. I had hoped to have that to myself.', 'You let {prev} fail unassisted. We may understand each other, which is a pity.'],
    defeat: [
      'I hurried once. A man fell from a scaffold. Today nobody fell. I count that.',
      'You finished before I did. I had allowed another thirty years.',
      'Well played. I shall take the stairs. I have always liked the view going down.',
    ],
    toll: ['Five districts stand in my shade. The shade is one coin in ten.', 'A tenth of today is mine. And of tomorrow. It adds up. That is all it does.'],
    'you-gain': [
      '{n} districts. I have moved my chair an inch.',
      'You have {n} districts. I have a calendar.',
      '{n} districts, already. I knew a man who had won by Wednesday. Then came Thursday.',
      '{n}. I have written it down. In pencil.',
    ],
    'he-gains': [
      '{n} districts. I did not do anything. That was the method.',
      'My shadow covers {n} districts by four o’clock. More, in winter.',
      '{n} districts have come to me, as water does. Nobody thanks the slope.',
      '{n}. You were busy. I was tall.',
    ],
    'he-took': [
      '{plot} changed hands this morning. It made no sound at all.',
      'I have acquired {plot}. You had not been keeping it company.',
      'I have {place} now. I shall do nothing to it for a year. It will improve.',
      'You will find {plot} has moved into the other column.',
    ],
    'you-took': [
      'You have taken {plot}. I sat in it on Sundays. I shall have to find another Sunday.',
      '{plot}. I see. I am not upset. This is what it looks like.',
      'The sum for {plot} was exact. So few people bring the right money.',
      'I never once raised my voice in {plot}. Please continue the custom.',
    ],
    'your-fire': [
      '{burnt} appears to be on fire. I shall draw the curtain a little.',
      '{burnt} had been muttering for days. I could hear it from the top floor.',
      'Fire is only haste, made visible. My condolences to {burnt}.',
      'Your fire is lighting my study. I have finished a chapter by it.',
    ],
    'his-fire': [
      '{burnt} burned. I was told within the minute, which I found excessive.',
      'A fire, at {burnt}. How sudden. I dislike sudden.',
      'We shall rebuild {burnt}. Slowly. There will be a committee of one.',
      'Everyone came down the stairs. I counted them. I always count them.',
    ],
    'he-bids': [
      'Tomorrow I shall own {plot}. I mention it so that you may say goodbye.',
      '{price} for {plot}, at the turn of the day. One visit from you would spoil it.',
      'I have been looking at {plot} for some time. Tomorrow I shall stop looking.',
      'An offer is standing at {plot}. It has excellent posture. You have one day.',
    ],
    sold: ['Three times its cost, for {plot}. You were in a hurry. I was not.', '{plot} is yours. I had been meaning to use it, in eleven years or so.'],
    era: ['They have dug down to the first stones. I recognise some of them.', 'A new age. I shall wait for it to become an old one. Then we can talk.'],
    lamp: ['I have been waiting for the lamp at {plot} to go out. We are at an impasse.', '{plot} is not for sale, at any price, to anyone. I have great respect for {plot}.'],
    square: ['You gave the lamp a few strangers, and it made a square. I sat there. Briefly.', '{plot} is a square. No roof, no rent, no purpose. I find that I approve.'],
    tunnel: ['There has always been a tunnel at {plot}. One only had to cross often enough.', 'Your runners found the passage at {plot}. I had been saving it.'],
  },
  { // ---- Ida Quill
    arrive: [
      'I bought a paper at your kiosk every morning. You never looked up. Hello.',
      'Ida Quill. I asked you for a job once. You were busy. So I learned it by watching.',
      "I’ve a notebook of everything you ever built. Page one is a kiosk. It’s a good page.",
    ],
    again: ["I’ve started a second notebook. It opens with your {types}.", "I lost, so I went looking for what you do when you lose. I couldn’t find the page.", "Hello again. I sat outside your kiosk for five days. You’re quite hard to leave."],
    m0: ["{prev} fell to {types}, in {dis}. I’d guessed that. I’m usually right about you.", 'You out-earned {prev}, exactly as you do on page forty. I brought the page.', '?prev=sable|{prev} gave me his pencil when he left. He says you rush. I said, no, you decide.'],
    m1: ["You took {prevs} places in the order I’d have taken them. Of course you did.", 'I know how you bought {prev} out. I practised it, on a map of you.'],
    m2: ['You stood by and let {prev} burn. I crossed out a line about you that night.', "{prev} went up in smoke and you waited. I keep mine calm. I didn’t learn that from you."],
    defeat: [
      "I copied every move you made. It turns out there’s a bit that doesn’t copy.",
      'You looked up. That was all I wanted, you know. The city was how I got your attention.',
      'Keep the notebook. Somebody else has been reading it at night. Not me. Be careful.',
    ],
    toll: ["Five districts are mine, so a tenth of yours is too. I didn’t make the rule. I read it.", "A tenth of your day comes to me now. I’m putting it all back in. Like you would."],
    'you-gain': [
      "{n} districts. Yes. That’s what I’d have done. That’s what I was ABOUT to do.",
      "{n} districts to you. I had you down for one fewer. I’ll fix the page.",
      "How did you know to go there? No, don’t tell me. {n}. Let me work it out.",
      "{n} districts. I’m furious, and I’m also underlining it.",
    ],
    'he-gains': [
      '{n} districts, all out of your book. You ought to be flattered.',
      "I did your trick with the {top}, and {n} districts fell over. It’s a very good trick.",
      '{n} districts. I keep turning round to show you.',
      "You’d have {n} districts too, if you’d had you to learn from.",
    ],
    'he-took': [
      "I took {plot}. You’d stopped visiting. I know how that feels.",
      "{plot} is mine! I’ve loved that corner since I was nine.",
      "I’ve got {place}! I used to press my nose against that window.",
      "You’d have taken {plot} from me. So I was you, a day early.",
    ],
    'you-took': [
      'You took {plot}. I had a good desk in there. It faced your side of the river.',
      "{plot}! I saw it coming. I wrote it down. I still didn’t stop you.",
      "So that’s what that move feels like from underneath. I’ll need a new page.",
      'All right, {plot} is yours. Look at it now and then. Things like being looked at.',
    ],
    'your-fire': [
      "{burnt} is burning. I’d have calmed it days ago. So would you, once.",
      "I drew a little flame beside {burnt} in the notebook last week. I should’ve told you.",
      "Are you tired? {burnt} burned. You don’t usually let things burn.",
      "You’re not supposed to let things burn. I’ve only got the one example to follow.",
    ],
    'his-fire': [
      "{burnt} burned, and I looked up what you’d do. There wasn’t a page for it.",
      'I copied your {top} and forgot to copy the buckets.',
      '{burnt}. I know. I was reading.',
      "Nobody’s hurt. I ran the whole way. I didn’t even stop to write it down.",
    ],
    'he-bids': [
      "I’ve offered for {plot}. Your way: the right money, and a day’s notice.",
      '{price} for {plot}, tomorrow. If you go and see it today, I will understand.',
      "You left {plot} alone. I’ve a whole chapter on what you leave alone.",
      "Tomorrow, {plot}. I’m telling you first because somebody ought to have told me things.",
    ],
    sold: ["Three times over, for {plot}. It’s what you’d have charged me.", "{plot} is yours. My initials are under the counter. Don’t paint over them."],
    era: [
      "The whole city’s out walking, one district at a time. I’ve mapped it. Try to keep up.",
      'Everyone in the street at once. I used to dream this, with a map under my pillow.',
      "The last age. You again, and me again. I’ve sharpened everything.",
    ],
    lamp: ["There’s a lamp at {plot} that isn’t on any map. I’ve checked. They’re my maps.", 'Nobody can buy {plot}. I think it wants different sorts of neighbours. I drew it a diagram.'],
    square: ["You did it. {plot} is a square. I was one café and a wrong idea away.", "I went and sat in the new square at {plot}. I didn’t copy anything for an hour."],
    tunnel: ["There’s a tunnel at {plot}! All those crossings. I’d been counting. A hundred.", "I knew about {plot} from an old map. I didn’t say. I’m saying that I didn’t say."],
  },
  { // ---- the champion
    letter1: [
      'You do not know me. I have begun to learn your city. Please go on as you are.',
      'Forgive the intrusion. I have been counting your windows. There is one you forgot.',
    ],
    letter2: [
      'I have now lived here many thousands of times. You were kind in most of them.',
      'I know which lamp you look at first. When you are ready, I will use the front door.',
    ],
  },
]

// ---------------------------------------------------------------- the last duel
// {day} today, {left} days still to play.
const DUEL: Lines = {
  start: [
    'Good evening. I learned your city in one night. I have been looking forward to the morning.',
    'Sixty days, and one kiosk each. I like this part best, before either of us knows.',
    'I have begun here many thousands of times. Never with somebody watching.',
    'After you. Although I should say, I am moving at the same moment.',
  ],
  leading: [
    'I am a little ahead. In the cities I remember, this is where people grow brave.',
    'Day {day}, and the sum favours me. Sums have been wrong. I was there.',
    'I know how this goes from here. I would so like to be interrupted.',
    'I am ahead, and I find I keep looking over at your windows.',
    'You are losing very beautifully. I mean it as information.',
  ],
  behind: [
    'You are ahead. I have gone quiet. It is not grief. It is arithmetic.',
    'Oh. I have not been here before. Would you mind if I looked around?',
    'You are winning on day {day}. I went back through all my cities. None of them had you.',
    'I played both sides of every street. I never met anyone who was enjoying it.',
  ],
  bid: [
    'I have made an offer for one of your places. You have a day. I would use it.',
    'Tomorrow one of your doors becomes mine. It has been waiting for you to call.',
    'I find it polite to give notice. One of your places is mine tomorrow, unless you go to it.',
    'You left something alone since yesterday. I noticed. Noticing is most of what I am.',
  ],
  took: [
    'It is mine now. I have left the lights on, as you had them.',
    'I paid you half as much again as you spent. I know it was worth more than that.',
    'I have owned this corner many thousands of times. I am told it smells of bread.',
    'I took it. In the cities where I hesitated, I was sorry. I am a little sorry anyway.',
  ],
  taken: [
    'You took that from me. I was using it. I suppose that is the point.',
    'I had plans for that corner. I have had them in every city. Now I am curious.',
    'Nobody has ever wanted that place back before. How did you know to?',
    'It is yours. The key is under the third stone. It is always under the third stone.',
  ],
  fire: [
    'Something is burning. It burns in all my cities, and I still look.',
    'A fire. It began days ago, very quietly. Most things do.',
    'There is smoke over the river. I have counted everyone. Everyone is there.',
    'A fire. You looked up before I did. I should like to know how that is done.',
  ],
  last: [
    'Day {day}. All my cities stop at sixty. I have never seen what comes after.',
    'Nearly done. Whoever wins, would you leave the lamps on a while?',
    'It always stops here. The trams, the bread, all of it. But you get to walk home.',
    'A few more mornings. I am spending mine slowly.',
  ],
  wins: [
    'It is finished, and it is mine. I thought it would be louder.',
    'I have won. Please come back. It is only a city when there are two of us.',
    'I won, which is ordinary. You stayed to the end, which was not.',
    'The last lamp has turned my colour. I kept hoping you would stop it.',
  ],
  loses: [
    'You have won. I checked it twice, hoping to be wrong, and hoping not to be.',
    'So this is what it is like. Thank you. Now show me day sixty-one.',
    'I learned your city in a night. You had simply been living in it. I see that now.',
    'Well done. I would shake your hand. Please imagine that I am good at it.',
  ],
  draw: ['Level, to the last coin. I did not know the city could do that.', 'Neither of us, then. I believe that is called sharing.'],
}
const MOMENT: Record<string, string> = {
  lastdays: 'last', last_days: 'last', 'last-days': 'last', 'last days': 'last', end: 'last', win: 'wins', won: 'wins', lose: 'loses', lost: 'loses', lead: 'leading', ahead: 'leading',
  arrive: 'start', 'he-gains': 'leading', 'you-gain': 'behind', 'he-bids': 'bid', 'he-took': 'took', 'you-took': 'taken', 'your-fire': 'fire', 'his-fire': 'fire', defeat: 'loses',
}
/** The champion in the finale. leading/behind/wins/loses are from its side of the river. */
export function duelLine(moment: string, day = 0): string {
  const k = DUEL[moment] ? moment : MOMENT[moment.toLowerCase()] || ''
  return pick(DUEL[k], hash(k) + Math.floor(day) * 3, { day: String(Math.max(0, Math.floor(day))) }, () => false)
}
/** The last page, a paragraph at a time. wins: the champion won. loses: you did. */
export const CLOSING: Record<'wins' | 'loses' | 'draw', string[]> = {
  loses: [
    'You have won. I went back through every city I remember, looking for the evening on which you did this. It is not there.',
    'In one night I learned what each corner earns. I did not learn why anyone would want to live on one.',
    'All my cities stop on day sixty. The bread is in the oven, the tram is on the bridge, and then there is nothing, and I begin again.',
    'Yours goes on. That is the half I could never take. Go home by the river. Leave one lamp lit. I should like to see what happens tomorrow.',
  ],
  wins: [
    'It is over, and the larger half is mine. I am sorry about the lamps. They turn my colour by themselves.',
    'You should know that it was not easy. There were evenings when I could not tell you from luck.',
    'I could begin again without you. I have done that many thousands of times. Nobody takes the wrong tram. Nobody is late for supper.',
    'So I will leave the door on the latch. Sixty days, one kiosk each. Come when you are ready. I have nowhere else to live.',
  ],
  draw: [
    'Level. I have counted it again, more slowly, for the pleasure of it.',
    'Half the city each. I had thought of that as a way of losing.',
    'Shall we leave it like this a while? You take the morning. I will keep an eye on the lamps.',
  ],
}
/** The two unsigned letters in full, for the letter card. */
export const LETTERS: Record<number, { heading: string; body: string[]; sign: string }> = {
  1: {
    heading: 'Slipped under the door of your first kiosk',
    body: [
      'You do not know me. I have taken a room in your city, if that is the word for it.',
      'I am learning the streets at night, when they are quiet. I find a corner, I open a shop, I lose. I begin again. It is going rather well.',
      'Please change nothing on my account.',
    ],
    sign: 'Someone who admires the lamps',
  },
  2: {
    heading: 'The same hand, better ink',
    body: [
      'I have lived here many thousands of times now. In some of them you were ruined by a theatre. In one we were partners. You would have liked that one.',
      'They all stop on the sixtieth day. I had assumed that everything did. Then I noticed that you do not.',
      'When you have finished with the others, I would like to call on you properly. One kiosk each. I will wipe my feet.',
    ],
    sign: 'Your lodger',
  },
}

// ---------------------------------------------------------------- speak
/** What a mogul says about something that has just happened. '' when nobody has anything to say. Keep the result: the city moves on. */
export function speak(g: Game, s: Say): string {
  const who = s.who, said = SAID[who]
  if (!said || !s.key) return ''
  if (who === CHAMPION && s.key !== 'letter') return duelLine(s.key, dayAt(s.t))
  const f = look(g), tk = cityTokens(g, f), log = g.s.log, d = dayAt(s.t)
  let pool: string[] | undefined = said[s.key], prev = -1
  const found = (ok: (e: LogEntry) => boolean): LogEntry | undefined => { for (let i = log.length - 1; i >= 0; i--) if (log[i].day <= d && log[i].day >= d - 2 && ok(log[i])) return log[i] }
  if (s.key === 'letter') pool = said['letter' + s.a]
  else if (s.key === 'arrive-memory' || s.key === 'defeat') {
    tk.types = MANY[s.a]; tk.type = ONE[s.a]; tk.dis = districtName(s.b) || undefined
    if (s.key === 'arrive-memory') {
      let m
      for (const x of g.mem) if (x.day <= d) m = x
      if (!m) pool = said.arrive
      else { prev = m.mogul; tk.prev = nameIn(prev); tk.prevs = possessive(tk.prev); pool = prev === who ? said.again : [...said['m' + m.how] || [], ...said.m0.filter(x => x[0] === '?')] }
    }
  } else if (s.key === 'you-gain' || s.key === 'he-gains') tk.n = count(s.a)
  else if (s.key === 'your-fire' || s.key === 'his-fire') { const e = found(e => e.kind === 3 && e.side === (s.key === 'his-fire' ? 1 : 0)); if (e) tk.burnt = plotNickname(e.p) }
  else if (s.a >= 0 && s.a < N) {
    tk.plot = plotNickname(s.a)
    const e = found(e => (e.kind === 2 || e.kind === 5) && e.p === s.a), k = e && e.type >= 0 ? e.type : typeAt(g, s.a), b = g.s.bid[1]
    if (k >= 0) tk.place = placeName(g, s.a, k)
    if (s.key === 'he-bids') { const c = b && b.p === s.a ? b.c : e ? e.amount : 0; if (c > 0) tk.price = money(c) }
  }
  return pick(pool, hash(s.t, s.key, who), tk, tester(g, f, prev))
}

// ---------------------------------------------------------------- idle remarks
const IDLE: string[][] = [
  [
    "You have {own} places, and you eat standing up. I’ve seen you.",
    '{angry} is in a mood. Send somebody with a broom and a kind word.',
    "?lead|You’re ahead. Put a scarf on. It’s windy up there.",
    "?behind|You look peaky. It’s only money. Also, I’m winning.",
    '?same|So many {top}. Variety, little one. Even soup wants an onion.',
    "I can see {best} from my kitchen. Pretty lights. I’d have used candles.",
    "I lay three extra places on Sundays. You can have one. It’s only a chair.",
    'Nobody has been to {lonely} since yesterday. Shops get lonely too.',
    "Put a café beside a workshop. Tired hands buy coffee. There, that one’s free.",
  ],
  [
    "Hear the hammering? That’s my {his} places saying good morning.",
    "?same|Nothing but {top}! In a row like that they steal each other’s lunch.",
    "{angry} is rattling. I like a rattle. You won’t.",
    "?lead|You’re ahead. I’ve hung your picture over the furnace. OVER it. Mostly.",
    "?behind|I’m ahead, my hands are full, and I’m singing. You can probably hear it.",
    "My workshops don’t need customers. They need a wall and somebody to shout at.",
    "?nowork|{own} places, and not one decent chimney among them!",
    'My dad could judge iron by the sound. {best} sounds like money.',
    'Who lets {lonely} stand idle a whole day? I get nervous if a door stays shut.',
  ],
  [
    '?night|Look at it. The whole city in evening dress, and not one of them can sing.',
    'We went to {best} in disguise. Leander signed autographs.',
    '?same|Nothing but {top}? Even a chorus line varies the hats.',
    '{angry} is about to make a scene. We know the signs. We invented two of them.',
    "?lead|You’re ahead. We aren’t worried. This is the bit before the interval.",
    "?behind|You’re behind, and you’re being marvellous about it. Are you acting?",
    "Our mother named us Hero and Leander. She hadn’t read to the end.",
    'A theatre wants all sorts for neighbours. So did we. We got pigeons.',
    "?rails|One of your trains runs under our stage. The soprano thinks it’s applause.",
    'You saved {landmark} from the last age. We saved the trunk.',
  ],
  [
    'You have {own} places. I could tell you which ones have been dusted.',
    'Nobody has looked in on {lonely} since yesterday. Not my business. Yet.',
    '{angry} needs calming. A quiet word costs less than a new roof.',
    "?same|So many {top}, side by side. They’ll quarrel over the same guests.",
    "?lead|You’re ahead. I’ve had the good glasses put away.",
    "?behind|You’re behind. I’ve sent you up a little something. It’s a bill.",
    'A workshop beside homes? Nobody sleeps, and then nobody shops. Do think.',
    'I still count the stairs when I go up. Eighty-four, at the front. I knew each one wet.',
    '?rails|Your trains shake my chandeliers. My guests find it romantic. Say nothing.',
    'I like {landmark}. It has stood through an age and it still wipes its feet.',
  ],
  [
    "Nobody’s been to {lonely} since yesterday. I’m only saying so because I’m nice.",
    "You’ve got {own} doors. I’ve been counting the ones that don’t shut.",
    "?lead|You’re winning! Great! Don’t look left.",
    "?behind|You’re behind. I’d go easy on you, but I’ve forgotten how it’s done.",
    '{angry} is in a foul temper. I could take it off your hands. Say, tomorrow.',
    'I like {best}. I like it the way a cat likes a table.',
    "Nobody can touch your places in the Harbour. Home’s home. Drives me up the wall.",
    'First door I ever owned, I opened and shut it for an hour.',
    "?night|Everyone leaves their curtains open at night. It’s like a catalogue.",
    "?same|{top}, {top}, {top}. You know I can pick that lock with my eyes shut now?",
  ],
  [
    'You have {own} places. I knew a man with {own} places. He had a lovely hat.',
    'I have been watching {best} for some time. It has not noticed.',
    '{angry} is about to be unpleasant. I would calm it. I would have calmed it.',
    '?same|A great many {top}. A row of the same thing is generally called a fence.',
    '?lead|You are ahead. It is early.',
    '?behind|You are behind. It is early.',
    'A tower wants tall neighbours of different trades. So few of us are lucky that way.',
    'A full till stops earning. I find that the saddest sentence in commerce.',
    '?night|I prefer the city at night. One can see who is still working.',
    'You kept {landmark} when everything else came down. I would have kept that one too.',
  ],
  [
    "You’ve {own} places. I’ve {own} drawings of them. The one of your kiosk is the best.",
    "?same|You’re leaning on {top} again. You do that when you’re nervous.",
    "{best} must be your favourite. You’d say you haven’t got one. I’ve got it written down.",
    "{angry} is getting cross. You’d normally have been round by now.",
    "?lead|You’re ahead. I’m not upset. I’m learning really fast.",
    "?behind|I’m ahead of you. It’s strange up here. There’s nobody to copy.",
    'If I build what you build, who am I when you stop? Never mind. Nice {top}.',
    'I still buy a paper at your kiosk every morning. I pay full price.',
    "You haven’t been to {lonely} since yesterday. It’s in the notebook, under ‘worrying’.",
    'The procession is in {crowd} today. You can hear the drums from your kiosk.',
    '{landmark} is still standing from the last age. You carried it through. I saw.',
  ],
  [
    'You have {own} places. In another city you had one more, and regretted it.',
    '{angry} usually burns about now. You still have time to be unusual.',
    'I like the hour when your lamps come on. I have never once been bored by it.',
    'You are fond of {best}. I can tell. I have learned what fond looks like, from outside.',
    'Nobody has called at {lonely} since yesterday. I know what it is to wait for a visit.',
    'I only knew the corners by their numbers. You are the one who calls it {bestcorner}.',
    '?lead|You are ahead of me. Please do not explain how. I should like to find out.',
    '?behind|I am ahead. I would trade some of it to know what you are thinking.',
    'I have had a great many evenings here, and no weather. Is it raining, where you are?',
  ],
]
/** An ambient remark from the rival in town about the city as it stands. Count n upwards to hear them all. '' when nobody is there. */
export function idleLine(g: Game, n: number): string {
  if (g.phase !== 1) return ''
  const f = look(g), tk = cityTokens(g, f), pool = IDLE[g.mogul]
  if (!pool) return ''
  tk.bestcorner = f.best >= 0 ? plotNickname(f.best) : undefined
  const open = pool.filter(x => fill(x, tk, tester(g, f)))
  return open.length ? pick(open, (hash(g.s.seed, g.mogul, 'idle') % 97) + Math.max(0, Math.floor(n)), tk, tester(g, f)) : ''
}

// ---------------------------------------------------------------- coming back
// lost: they bought a place of yours. won: your runners bought one of theirs. waste: full tills. {away} how long, {lost} {won} the corner.
const BACK: Lines[] = [
  {
    lost: ['While you slept I took {lost}. You should sleep. You should also visit things.'],
    won: ["Your people bought {won} while you were out. They don’t even wait for you now."],
    fire: ['You were gone {away} and something burned. I made coffee for the firemen.', 'There was a fire while you were out. It is out too. Go and sweep.'],
    waste: ['Your tills filled up and stopped. {wasted}, spilled like milk. Send a runner round.'],
    rich: ['You slept, and {earned} came in. Good. Did you dream? You should dream.', '{earned} while you were gone. See? You can sit down and the world goes on.'],
    quiet: ["There you are. Your coffee’s cold. I made it when you left.", 'Gone {away}, and not one postcard.'],
  },
  {
    lost: ['You were gone {away}! I got bored! I bought {lost}!'],
    won: ['Your lot bought {won} off me while you snored. Sneaky. Well drilled!'],
    fire: ['Morning! Something of yours burned down a bit. I kept it company.', 'You missed a fire. Good one. Nobody hurt, plenty of colour.'],
    waste: ['{wasted}, gone, because your tills were full! Buckets! You want more buckets!'],
    rich: ["{earned} while you were out? Who’s running it? Whoever it is, keep them!", 'You went to bed and made {earned}. I hit things all day. Where is the justice?'],
    quiet: ["You’re back! I’ve been hitting the same nail since you left.", "{away}! I’ve been shouting at an empty street for {away}!"],
  },
  {
    lost: ['You left at the interval, so we took {lost}. It was in the programme.'],
    won: ['You stole {won} from the wings without even appearing! What an entrance.'],
    fire: ["There was a fire while you were out. Everyone was marvellous. You’d have hated it.", 'You missed the fire. We saved you a seat. It is a little singed.'],
    waste: ['{wasted}, lost to full tills. A packed house, and nobody at the box office.'],
    rich: ["{earned}, and you weren’t even on stage. We find that deeply unfair.", 'You made {earned} lying down. We had to dance for ours.'],
    quiet: ['You were gone {away}. We have aged visibly. Leander has a cane now.', 'You came back! Hero said you would. Leander had already written the elegy.'],
  },
  {
    lost: ["You had a visitor while you were out. Me. I’ve taken {lost}."],
    won: ['Your staff took {won} in your absence. They knocked first. I was impressed.'],
    fire: ["There was a fire on your side. I’d have rung, but one hates to wake people.", 'Something of yours burned last night. I had your chairs brought in from the rain.'],
    waste: ["{wasted}, turned away at full tills. I’ve seen ruder things, but not many."],
    rich: ['{earned} came in while you rested. That is the sound of good staff. Silence.', 'You were out {away} and earned {earned}. I trust you slept on a decent mattress.'],
    quiet: ['Welcome back. Your messages: none. Your lamps: lit. My compliments to the runners.', 'You were away {away}. I had your windows looked at. Only looked at.'],
  },
  {
    lost: ['You were gone {away}. What did you THINK would happen? {lost} is mine.', '?many|{lostn} of yours while you slept. I barely had time to try the doors.'],
    won: ['You robbed me in your SLEEP? {won}? I want to hate this more than I do.'],
    fire: ["Something of yours burned while you were gone. I saved a chair. It’s my chair now.", 'You had a fire. I stood outside and shouted. You were out. So I shouted louder.'],
    waste: ["{wasted}, stuck outside full tills. If you won’t pick it up, I know people."],
    rich: ["{earned} while you were away. You should go away more. No, wait. Don’t.", '{earned}, and nobody home. Do you know what that does to a person like me?'],
    quiet: ["You’re back! I was just leaving. By the window. No reason.", 'Gone {away}, and I only tried the handle once. Growth.'],
  },
  {
    lost: ['You were away {away}. I was not. {lost} is mine.'],
    won: ['Your people took {won} while you slept. I heard them. I let them finish the stairs.'],
    fire: ['There was a fire in your absence. It was very punctual.', 'Something of yours burned. Everyone got down the stairs. I made certain.'],
    waste: ['{wasted}, lost to full tills. Waiting is free. It is only the tills that charge.'],
    rich: ['{earned}, and you were not even there. You see? You are learning to sit.', 'You did nothing for {away} and earned {earned}. Welcome to my profession.'],
    quiet: ['You have been gone {away}. I had not looked up.', 'Ah. You were out. I wondered why it was so well managed.'],
  },
  {
    lost: ["I took {lost} while you were out. I kept thinking you’d walk in."],
    won: ["You took {won} without even being here. How am I meant to copy THAT?"],
    fire: ['Something burned while you were gone. I wrote down the time, in case you wanted it.', "There was a fire. I went over. I know it’s yours. I went anyway."],
    waste: ["{wasted}, lost at full tills. You’d have sent a runner. I waited for you to."],
    rich: ['{earned} while you slept. I stayed up to see how it was done.', "{earned}! And you weren’t even looking. That’s the page I can never get right."],
    quiet: ["You’re back! I mean. You’re back. I hadn’t noticed.", "You were gone {away}. I didn’t count. It’s just written here."],
  },
  {
    lost: ['You were away {away}, and I took {lost}. It seemed wrong to wait, and wrong not to.'],
    won: ['You took {won} without being here. I have gone back and looked at that twice.'],
    fire: ['Something burned while you were out. I stayed with it until it was over.'],
    waste: ['{wasted}, lost at full tills. In my first cities I did that too. One is so busy, early on.'],
    rich: ['{earned}, while you were somewhere else. I often wonder about somewhere else.'],
    quiet: ['You came back. In most of my cities nobody comes back. It simply begins again.', 'You were gone {away}. I kept your lamps company. I hope that was all right.'],
  },
]
function awayWords(sec: number): string {
  const h = sec / 3600
  return h < 0.1 ? 'a few minutes' : h < 0.75 ? 'half an hour' : h < 1.5 ? 'an hour' : h < 20 ? count(Math.round(h)) + ' hours' : h < 36 ? 'a whole day' : count(Math.min(99, Math.round(h / 24))) + ' days'
}
const lastSaid = (r: Report, keys: string[]): Say | undefined => { for (let i = r.says.length - 1; i >= 0; i--) if (keys.includes(r.says[i].key)) return r.says[i] }
/** Whose face goes beside returnLine: an index into CAST, or -1 for nobody. */
export function returnSpeaker(g: Game, r: Report): number {
  const x = lastSaid(r, ['defeat', 'arrive', 'arrive-memory'])
  return x && (x.key !== 'defeat' || g.phase !== 1) ? x.who : g.phase === 1 ? g.mogul : -1
}
/** The rival’s remark when you return. If one fell or arrived while you were out, that is what you hear. '' when nobody is there. */
export function returnLine(g: Game, r: Report): string {
  const x = lastSaid(r, ['defeat', 'arrive', 'arrive-memory'])
  if (x && (x.key !== 'defeat' || g.phase !== 1)) return speak(g, x)
  const said = BACK[g.mogul], s = g.s
  if (g.phase !== 1 || !said) return ''
  const rich = (a: number[]) => a.reduce((b, p) => (b < 0 || s.inv[p] > s.inv[b] ? p : b), -1), l = rich(r.lost), w = rich(r.won), away = r.to - r.from
  const tk: Tokens = { lost: l >= 0 ? plotNickname(l) : undefined, won: w >= 0 ? plotNickname(w) : undefined, lostn: count(r.lost.length), earned: r.earned > 0 ? money(r.earned) : undefined, wasted: r.wasted > 0 ? money(r.wasted) : undefined, away: awayWords(away) }
  const key = l >= 0 ? 'lost' : w >= 0 ? 'won' : r.fires > 0 ? 'fire' : r.wasted > r.earned * 1.5 && r.wasted > 100 ? 'waste' : r.earned > 0 && away >= 1800 ? 'rich' : 'quiet'
  return pick(said[key], hash(r.from, r.to, 'back'), tk, n => n === 'many' && r.lost.length > 1)
}

// ---------------------------------------------------------------- event cards
const DEFECTOR = [
  ['The nephew with the flour on his sleeves', 'He carried the soup for eleven years and was never once asked if he liked soup.'],
  ['The bookkeeper, slightly deaf', 'She has kept his books through nine fires and would like, just once, to hear a clock tick.'],
  ['The prompter', 'He has whispered every line they ever said, and he would like to say one himself.'],
  ['The night porter', 'He knows who comes in late, and by which stair. He is very tired of knowing.'],
  ['The locksmith', 'She has changed four hundred locks and has begun to dream about doors.'],
  ['The clerk from the top floor', 'He was told in his first week that it would soon be time for lunch. That was in spring.'],
  ['The girl who sharpens the pencils', 'She says the notebook has a page about her too, and it is wrong.'],
]
const TENANT = [
  ['Nonna Pia wants a kitchen', 'One stove, one window, no rent the first winter. She says you look thinner than when she left.'],
  ['Bruno Kladd is at the door', 'He knocked. It took the hinges off. He wants a small forge in a back yard, and he will fix the hinges.'],
  ['The Vale Twins want an attic', 'High ceiling, bad heating, a view of the lights. They have brought the trunk. They have started unpacking.'],
  ['Odile Marchetti requires a room', 'She has inspected all of yours and chosen the worst, so as to have something to do.'],
  ['Cass Orlov, on the front step', 'She could have come in through the window. She rang the bell. She would like you to notice that.'],
  ['Mr. Sable is waiting downstairs', 'He has been there since Tuesday. He would like a chair near a window. He is in no hurry about it.'],
  ['Ida Quill, with a suitcase', 'She has one suitcase and nine notebooks, and she says she can start on Monday.'],
]
export interface EventCard { title: string; body: string; accept: string; alt: string }
/** The open question on the table, or null. accept is answer(g, 0), alt is answer(g, 1), with its price if it has one. */
export function eventCard(g: Game): EventCard | null {
  const e = g.event, s = g.s
  if (!e || e.done || e.choice >= 0) return null
  const here = g.phase === 1 && !!CAST[g.mogul], who = here ? nameIn(g.mogul) : 'your next rival', whose = here ? possessive(who) : 'the other', they = CAST[g.mogul] ? CAST[g.mogul].they : THEY
  let inc = 0
  for (let p = 0; p < N; p++) if (s.own[p] === 0) inc += s.rate[p]
  const card = (title: string, body: string, accept: string, alt: string): EventCard => ({ title: cap(title), body: cap(body), accept, alt })
  const place = (p: number) => placeName(g, p, typeAt(g, p))
  if (e.kind === 0) {
    const d = districtName(e.target)
    return card(`${d} wants a festival`, `Lanterns, drums, somebody’s uncle on a trumpet. Three times the crowd in ${d} for a day. Afterwards every place there, yours or not, is one step rowdier.`, 'Let them dance', 'Not this year')
  }
  if (e.kind === 1) {
    const theirs = s.map.edges.some(([a, b]) => s.own[a] === 1 && s.own[b] === 1 && b - a <= 12 && !(b - a === 12 && Math.floor(a / 12) === 4))
    return card('The pipes have to come up', `Tomorrow the street between ${plotNickname(e.target)} and ${plotNickname(e.other)} closes for three days. Nobody walks it: not customers, not runners.` + (theirs ? ` The foreman says ${whose} streets have pipes too.` : ' The foreman would look elsewhere for a price, though he has nowhere else to look.'),
      'Let them dig', `${theirs ? 'Send them to ' + who : 'Pay him anyway'}: ${money(inc * 300)}`)
  }
  if (e.kind === 2) {
    if (e.target < 0) return null
    return card(`Raised voices at ${place(e.target)}`, `They are painting signs in the back room, and the spelling is getting angrier. Tomorrow they walk out: half the money from ${plotNickname(e.target)}, and tempers a short way from fire. Or settle it tonight.`, 'Let them walk', `Settle it: ${money(inc * 180)}`)
  }
  if (e.kind === 3) {
    if (e.target < 0) return null
    return card(`${place(e.target)}, quietly for sale`, `${who} would part with ${plotNickname(e.target)}, every floor of it, for three times what ${they.sub} put in. No sign in the window. You heard it from the man who does the windows.`, 'Let it go', `Buy it: ${money(3 * s.inv[e.target])}`)
  }
  if (e.kind === 4) {
    const [n, line] = DEFECTOR[e.target] || DEFECTOR[0], r = nameIn(e.target)
    return card(`${n} wants to change sides`, `${line} Take them in, and ${r} will want your places more than ever. Send them home, and ${r} will leave your doors alone for thirty days.`, 'Take them in', 'Send them home')
  }
  if (e.kind === 5) {
    const [n, line] = TENANT[e.target] || TENANT[0]
    return card(n, `${line} Say yes, and everything you own earns five in a hundred more. Say no, and ${who} gets that instead.`, 'Give them a key', 'Turn them away')
  }
  return null
}

// ---------------------------------------------------------------- the newspaper
export const PAPER = 'The Evening Lamp'
// 0: yours, 1: the rival’s
const NEWS: Record<string, string[]> = {
  '00': ['{place} opens at {plot}', 'New {type} at {plot}. Queue forms, disperses, forms again', '{place}: first customer reports being first customer', 'Lights on at {plot}. It is {place}', '{plot} gets a {type}. Neighbours “not surprised”'],
  '01': ['{rivals} newest: {place}, at {plot}', '{place} opens under {rival}. Ribbon cut, then kept', 'A {type} for {plot}, courtesy of {rival}', '{plot} goes to {rival}. It is a {type}'],
  '10': ['{place} is now {tier}, says everyone', '{place} adds floors. Pigeons reconsider', '{tier}: {place} grows again', '{plot} casts a longer shadow. Thank {place}'],
  '11': ['{place} grows. {rival} said to be humming', '{rivals} {place} now {tier}', 'More floors at {place}. Neighbours lose a sunset'],
  '20': ['SOLD: {place} leaves {rival} for {price}', '{place} changes sides. {rival} asked for comment, asked us to leave', '{plot} is won. {price} counted twice'],
  '21': ['{rival} takes {place} for {price}', '{place} lost to {rival}. Sign stays, locks do not', '{plot} falls to {rival}. Nobody had been round to see it'],
  '30': ['FIRE at {plot}. {place} loses two floors', '{place} burns. Everyone out, including the cat', 'Smoke over {plot}. “It had been grumbling for days”'],
  '31': ['Fire at {rivals} {place}. Two floors gone', 'FIRE at {plot}. {rival} seen carrying buckets', '{place} burns. {rival} declines to discuss it'],
  '40': ['All change at {plot}: it is a {type} now', '{plot} reopens as {place}', 'Out with the old at {plot}. In with {place}'],
  '41': ['{rival} guts {plot}, reopens it as {place}', '{plot} becomes a {type}. {rival} calls it “obvious”'],
  '50': ['Offer in for {rivals} {place}: {price}', '{price} on the table for {place}. {rival} pretends not to look', 'Who wants {plot}? You do, it seems, for {price}'],
  '51': ['{rival} offers {price} for {place}. One day to answer', '{rival} seen measuring the curtains at {plot}', '{place} has an admirer. It is {rival}'],
  '6': ['City Hall cannot decide about {plot}. Come back in three days', 'Two bids, one plot. {plot} locked while City Hall has a sit-down', '{plot}: both sides arrive at once, both sent home'],
  '7-0': ['{rival} out-earned, and out. Five districts go amber', '{rivals} lights go down. City checks its change, finds it correct', 'The end of {rival}. “We never saw the sum coming”'],
  '7-1': ['{rival} bought out, one door at a time', 'Last key handed over. {rival} leaves with a hat and a bag', '{rivals} city sold in pieces. Buyer has all the pieces'],
  '7-2': ['{rival} undone by smoke. Nobody was watching the stoves', '{rivals} empire burns down, bit by bit, while everyone waits', 'Ashes on the far bank. {rival} is gone'],
  '80': ['YOURS. The last lamp turns amber on day {day}', 'City chooses. It chooses you'],
  '81': ['The windows went pale last night. {rival} has the city', 'Day {day}: {rival} wins, and apologises'],
  '8': ['DEAD LEVEL. City to be shared, details to follow for ever'],
}
function rivalOn(g: Game, day: number): number {
  for (const m of g.mem) if (m.day >= day) return m.mogul
  if (g.phase === 1 && CAST[g.mogul]) return g.mogul
  return g.mem.length ? g.mem[g.mem.length - 1].mogul : Math.min(g.mogul, CAST.length - 1)
}
/** One line for the city newspaper about something in s.log. '' if it is not news. */
export function headline(g: Game, e: LogEntry): string {
  const who = e.kind === 7 ? e.type : rivalOn(g, e.day), r = nameIn(who)
  let key = String(e.kind)
  if (e.kind <= 5) key += e.side === 1 ? '1' : '0'
  else if (e.kind === 7) key += '-' + (NEWS['7-' + e.amount] ? e.amount : 0)
  else if (e.kind === 8 && e.side >= 0) key += e.side
  const k = e.type >= 0 && e.kind < 6 ? e.type : e.p >= 0 ? typeAt(g, e.p) : -1
  const tk: Tokens = {
    rival: r || undefined, rivals: r ? possessive(r) : undefined, day: String(e.day), plot: e.p >= 0 ? plotNickname(e.p) : undefined, place: e.p >= 0 && k >= 0 ? placeName(g, e.p, k) : undefined,
    type: ONE[k], price: e.amount > 0 ? money(e.amount) : undefined, tier: e.kind === 1 ? milestone(e.amount) : undefined,
  }
  return pick(NEWS[key], hash(e.day, e.kind, e.p, e.side), tk, () => false)
}

// ---------------------------------------------------------------- the ages of the city
export interface EraText { name: string; short: string; changes: string[]; text: string }
export const ERA_TEXT: EraText[] = [
  {
    name: 'The Street', short: 'One kiosk, one river, one rival at a time.',
    changes: ['Tap tills, build next door, send runners round.', 'Lead five districts for three days, and a rival leaves the city.'],
    text: 'It starts with a hatch, a lamp and a stack of newspapers. The man from the tram buys one without looking at you. By evening he has told somebody there is a kiosk by the old slip, and somebody has asked who keeps it.',
  },
  {
    name: 'The Dig', short: 'Every floor comes down. The addresses stay yours.',
    changes: ['Three rail lines, four stations each. Stations on one line count as next-door neighbours.', 'The city may take a charter.', 'Runners carry a third order.', 'What you earned before multiplies everything you earn now.'],
    text: 'They opened the street like a drawer and found an older street inside. For a month everyone walked on planks and lowered their voices. Then a light came up out of the ground, with a wind before it, and a small boy waved the first train in as if he had been expecting it.',
  },
  {
    name: 'The Night', short: 'Each address has two faces, and the city changes at dusk.',
    changes: ['Every plot holds a day place and a night place. Build both.', 'They change over every two minutes.', 'By night the crowds come from theatres, hotels and workshops, and the homes go dark.'],
    text: 'Nobody decided it. One evening the baker shut, and someone else came down the same steps, lit a red lamp and opened the same door. Now there are two cities on one set of keys. They have never met. They leave each other notes about the drains.',
  },
  {
    name: 'The Procession', short: 'The whole city walks, one district at a time.',
    changes: ['A great crowd fills one district for two days, then moves on.', 'Everywhere else, the streets are nearly empty.', 'When the last mogul falls, somebody else comes to the door.'],
    text: 'First it was a band, then the people behind the band, then the people who wanted to know what the people were following. It has not gone home since. Children have learned to walk in it. Wherever it stops there is money in the street like rain, and on the third morning only the sweepers.',
  },
]
/** Indexed like CHARTERS in the core. */
export const CHARTER_TEXT: { name: string; line: string; does: string }[] = [
  { name: 'No charter', line: 'The city minds its own business, and yours.', does: 'Ordinary rules. A new charter stands for at least thirty days.' },
  { name: 'Guild City', line: 'Every trade to its own street, and every street its own banner.', does: 'The same trade side by side earns more, not less. Customers walk only one street, not two.' },
  { name: 'Carnival', line: 'The mayor has been seen in a mask. The mayor may be the mask.', does: 'Homes, theatres and hotels send half as many people again. Trouble grows twice as fast.' },
  { name: 'Deep Tills', line: 'Big drawers, slow feet, long afternoons.', does: 'Tills hold three times as much. Runners walk at half speed.' },
]
export const TYPE_TEXT: { name: string; line: string; wants: string }[] = [
  { name: 'Kiosk', line: 'A hatch, a lamp and an opinion about the weather.', wants: 'Wants a few people within two streets. Cheap, and never too proud to stand anywhere.' },
  { name: 'Homes', line: 'Washing on the line, a piano nobody has tuned.', wants: 'Sends customers to every shop within two streets. Hates a workshop next door.' },
  { name: 'Café', line: 'Two chairs, one table, forty years of gossip.', wants: 'Wants people nearby, with a workshop or a theatre next door.' },
  { name: 'Workshop', line: 'Sparks till six, swearing till seven.', wants: 'Needs no customers. Cafés and markets love it, homes do not. Gets rowdy.' },
  { name: 'Market', line: 'Everything is fresh, and everything is the last one.', wants: 'Wants a crowd, and workshops next door. Gets a little rowdy.' },
  { name: 'Theatre', line: 'Gilt in front, string behind.', wants: 'Wants a crowd, and every neighbour a different trade. The rowdiest place in the city.' },
  { name: 'Depot', line: 'Carts, crates, and one very calm horse.', wants: 'Earns nothing. Tills within two streets hold three times as much, and next door stays calm.' },
  { name: 'Hotel', line: 'Four hundred pillows. Somebody counts them.', wants: 'Needs no customers, and sends plenty out. Wants theatres next door.' },
  { name: 'Tower', line: 'You can see the sea from the top, and what you owe for it.', wants: 'Wants neighbours of different trades, all as tall as itself. Sulks alone.' },
]
/** Names for each ten levels: MILESTONES[0] is a new place. */
export const MILESTONES = ['New', 'Painted', 'Known', 'Busy', 'Well loved', 'Famous', 'Grand', 'Storied', 'On the postcards', 'On the coins', 'Older than the river, people say', 'Legend']
export function milestone(tier: number): string {
  const t = Math.max(0, Math.floor(tier)), L = MILESTONES.length - 1
  return t <= L ? MILESTONES[t] : 'Legend, ' + (t - L + 1) + ' times over'
}

export const HINTS: Record<string, string> = {
  tap: 'Tap a lit place to empty its till. A till holds two minutes of money, then stops.',
  build: 'Tap dark ground near your places to build. Each new plot costs more than the last.',
  neighbours: 'Look next door first. The same trade side by side earns less. Good company earns more.',
  runner: 'Draw a loop through up to ten places. Your runner empties each till on the way round.',
  cards: 'Give a runner orders to follow at each stop. The first order that can be done, is done.',
  trouble: 'Theatres, markets and workshops get rowdy. Calm them in time, or they burn.',
  takeover: 'Surround a rival place that is angry or ignored, and you can buy it from under them.',
  rival: 'After fifteen days, lead five districts for three days running. Your rival falls.',
  rails: 'Draw a line of up to four stations. On one line, stations count as next-door neighbours.',
  night: 'Each address has a day place and a night place. They swap every two minutes. Build both.',
  crowd: 'The procession fills one district for two days, then moves. Be there before it is.',
  landmark: 'One place crosses into the next age with its floors on. Nobody can ever take it.',
  duel: 'Sixty days, one kiosk each. Collect the most, or lead seven districts for three days.',
}

// ---------------------------------------------------------------- when the city says no
const NO: Record<string, string> = {
  his: 'That one belongs to {rival}.', yours: 'That one is already yours.', 'nobody can buy this one': 'The lamp is not for sale. City Hall was quite firm about it.',
  'City Hall is undecided': 'City Hall is still thinking about this plot.', 'too far from your places': 'Too far from home. Build closer first.', 'not unlocked': 'You have not earned enough to try this yet.',
  'not enough money': 'Not enough in the drawer.', 'cannot grow this': 'This one is as big as it gets.', 'nothing to calm': 'All quiet here.', 'cannot change this': 'This place stays as it is.',
  'not enough put into this place yet': 'Put more into this place before you change its trade.', 'you already have an offer open': 'You already have an offer out. One at a time.',
  'the banks want you to wait': 'You bought a place only days ago. The bank would like a rest.', 'he will not sell': 'Not for sale. It is calm, or visited, or among friends.', 'no such runner': 'You need more places before another runner will sign on.',
  'the Dig has not begun': 'Nobody has started digging yet.', 'no such line': 'Three lines is all the ground will hold.', 'a line needs two stations': 'A line needs somewhere to go. Pick a second station.',
  'nothing to answer': 'Nobody is asking.', 'choose a place you own': 'Choose a place of your own to carry across.', 'not yet': 'The city is not ready to turn yet.',
  'charters begin with the second era': 'Charters begin with the Dig.', 'a charter stands for thirty days': 'The ink is still wet. A charter stands for thirty days.',
}
/** The core answers in short internal phrases; this is how the player reads them. */
export function refusal(g: Game, reason: string | null): string {
  if (!reason) return ''
  const who = CAST[g.mogul] && g.phase === 1 ? nameIn(g.mogul) : g.mem.length ? nameIn(g.mem[g.mem.length - 1].mogul) : 'somebody else'
  return (NO[reason] || cap(reason) + '.').replace('{rival}', who)
}
