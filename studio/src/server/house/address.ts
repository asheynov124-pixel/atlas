/**
 * Matching a street address to the tax records. A map point often lands in the road, on no property
 * at all, so the property is found by its street number and name among the ones nearby.
 */

const TYPES: Record<string, string> = {
  STREET: 'ST', ST: 'ST', STR: 'ST', AVENUE: 'AVE', AVE: 'AVE', AV: 'AVE', ROAD: 'RD', RD: 'RD', PLACE: 'PL', PL: 'PL', TERRACE: 'TER', TER: 'TER', TERR: 'TER', BOULEVARD: 'BLVD', BLVD: 'BLVD', BL: 'BLVD', DRIVE: 'DR', DR: 'DR',
  COURT: 'CT', CT: 'CT', LANE: 'LN', LN: 'LN', HIGHWAY: 'HWY', HWY: 'HWY', PARKWAY: 'PKWY', PKWY: 'PKWY', PKY: 'PKWY', TURNPIKE: 'TPKE', TPKE: 'TPKE', TPK: 'TPKE', CIRCLE: 'CIR', CIR: 'CIR', SQUARE: 'SQ', SQ: 'SQ', PLAZA: 'PLZ', PLZ: 'PLZ', WAY: 'WAY', WALK: 'WALK', ALLEY: 'ALY', ALY: 'ALY',
};
const WAYS: Record<string, string> = { NORTH: 'N', NO: 'N', N: 'N', SOUTH: 'S', SO: 'S', S: 'S', EAST: 'E', E: 'E', WEST: 'W', W: 'W' };
const SPELLED: Record<string, string> = {
  SAINT: 'ST', MOUNT: 'MT', FORT: 'FT', JUNIOR: 'JR', FIRST: '1ST', SECOND: '2ND', THIRD: '3RD', FOURTH: '4TH', FIFTH: '5TH', SIXTH: '6TH', SEVENTH: '7TH', EIGHTH: '8TH', NINTH: '9TH', TENTH: '10TH', ELEVENTH: '11TH', TWELFTH: '12TH',
  THIRTEENTH: '13TH', FOURTEENTH: '14TH', FIFTEENTH: '15TH', SIXTEENTH: '16TH', SEVENTEENTH: '17TH', EIGHTEENTH: '18TH', NINETEENTH: '19TH', TWENTIETH: '20TH',
};
/** One spelling for a word of a street's name, whichever way it was written. */
export const oneSpelling = (word: string) => TYPES[word] ?? WAYS[word] ?? SPELLED[word] ?? word;

export interface Street {
  /** 104 to 106 for "104-106 MAIN ST", or the same number twice. */
  from: number;
  to: number;
  letter: string;
  /** The name without its type or direction: "BROAD" for "920 N Broad Street". */
  name: string[];
  type: string;
  way: string;
  rear: boolean;
}

/** Reads "920 Broad Street, Newark NJ" or the records' own "104-106 SO 7TH ST REAR". Null without a street number. */
export function readStreet(raw: string): Street | null {
  const line = raw.toUpperCase().split(',')[0].replace(/[.'’]/g, '').replace(/ 1\/2\b/, '').replace(/#.*$|\b(UNITS?|APT|APARTMENT|FLOOR|FL|SUITE|STE)\b.*$/, '').replace(/\s+/g, ' ').trim();
  const m = line.match(/^(\d{1,6})([A-Z])?(?:\s*[-–&/]\s*(\d{1,6})([A-Z])?)?\s+(.+)$/);
  if (!m) return null;
  const from = Number(m[1]);
  // "104-06" means 104 to 106.
  let to = m[3] ? Number(m[3]) : from;
  if (to < from) to = Number(m[1].slice(0, -m[3].length) + m[3]);
  if (to < from) to = from;
  const rear = /\b(REAR|RR)\b/.test(m[5]);
  let words = m[5].replace(/\b(REAR|RR)\b.*$/, '').split(/[^A-Z0-9]+/).filter(Boolean);
  // Everything after the type is the town, except a direction: "KENNEDY BLVD EAST".
  const typeAt = words.findIndex((w, i) => i > 0 && w in TYPES);
  let type = '';
  let way = '';
  if (typeAt > 0) {
    type = TYPES[words[typeAt]];
    way = WAYS[words[typeAt + 1]] ?? '';
    words = words.slice(0, typeAt);
  }
  if (!way && words.length > (type ? 1 : 2) && words[0] in WAYS) way = WAYS[words.shift()!];
  const name = words.map(oneSpelling).filter((w) => w !== 'JR');
  return name.length ? { from, to, letter: m[2] ?? '', name, type, way, rear } : null;
}

/** 0: the same address. 1: inside a range such as 104-106. 2: close enough to ask about. Null: a different one. */
export function closeness(a: Street, b: Street): 0 | 1 | 2 | null {
  if ((a.type && b.type && a.type !== b.type) || (a.way && b.way && a.way !== b.way)) return null;
  const same = a.name.join(' ') === b.name.join(' ');
  const [few, many] = a.name.length < b.name.length ? [a.name, b.name] : [b.name, a.name];
  if (!same && !few.every((w) => many.includes(w))) return null;
  const exact = a.from === b.from && a.to === b.to;
  // The two sides of a street have odd and even numbers, so 105 isn't inside 104-106.
  if (!exact && !(a.from <= b.to && b.from <= a.to && a.from % 2 === b.from % 2)) return null;
  if (!same || a.type !== b.type || a.way !== b.way || a.letter !== b.letter || a.rear !== b.rear) return 2;
  return exact ? 0 : 1;
}

/** The records are in capitals: "920 BROAD ST" becomes "920 Broad St". */
export const inTitleCase = (s: string) => s.toLowerCase().replace(/(^|[\s\-/(])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase()).trim();

/** Towns whose own name ends in "City", so it isn't dropped. */
const REAL_CITIES = /^(jersey|union|atlantic|ocean|sea isle|gloucester|margate|absecon|egg harbor)$/i;
/** "NEWARK CITY" becomes "Newark" and "NUTLEY TWP" becomes "Nutley Township". */
export function townName(raw: string): string {
  const s = inTitleCase(raw.replace(/\s+/g, ' ').trim()).replace(/ Twp$/, ' Township').replace(/ Boro$/, ' Borough');
  const m = s.match(/^(.+) (City|Town)$/);
  return m && !(m[2] === 'City' && REAL_CITIES.test(m[1])) ? m[1] : s;
}

/** A town without the kind of town it is: "Nutley Township" and "Nutley" are both "nutley". Union City isn't Union. */
export const bareTown = (town: string) => town.toLowerCase().replace(/^city of /, '').replace(/( (township|twp|borough|boro|village|town))+$/, '').trim();
export const sameTown = (a: string, b: string) => bareTown(a) === bareTown(b);
/** Whether some text names this town. "Newark" isn't "East Newark", and "Orange" isn't "West Orange". */
export const mentionsTown = (text: string, town: string) => new RegExp(`(?<!\\b(?:east|west|north|south) )\\b${bareTown(town).replace(/[^a-z ]/g, '.')}\\b`, 'i').test(text);

/** True when it says which town as well as which street. as well as which street. */
export const namesATown = (address: string) => /,\s*[a-z]/i.test(address) || /\b\d{5}(-\d{4})?\s*$/.test(address) || /\b(n\.?j\.?|new jersey)\b/i.test(address);

export const zipIn = (address: string) => address.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1] ?? null;
/** Whether it names a town or ZIP code that a place can be checked against. "920 Broad St, NJ" doesn't. */
export function saysWhere(address: string): boolean {
  if (zipIn(address) || townFromAddress(address)) return true;
  const words = address.toUpperCase().replace(/\b(N\.?J\.?|NEW JERSEY)(?!\w)|\b(UNIT|APT|FLOOR)\b.*$/g, ' ').split(/[^A-Z0-9]+/).filter(Boolean);
  const type = words.findIndex((w, i) => i > 1 && w in TYPES);
  return type > 0 && words.slice(type + 1).some((w) => w.length > 2 && !(w in WAYS));
}

/** The town from an address with commas, for when nothing better is known. Never any part of the street. */
export function townFromAddress(address: string): string | null {
  const parts = address.split(',').map((s) => s.trim());
  return parts.length > 1 && /^[a-z][a-z .'-]{2,40}$/i.test(parts[1]) && !/^(nj|new jersey|unit|apt)\b/i.test(parts[1]) ? townName(parts[1].replace(/\s+(nj|new jersey)$/i, '')) : null;
}
