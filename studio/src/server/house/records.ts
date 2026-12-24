import { addDays, etDate, load } from '../duel/figures.js';
import { safeFetch } from '../research/fetch.js';
import { closeness, inTitleCase, mentionsTown, readStreet, sameTown, saysWhere, townName, zipIn, type Street } from './address.js';
import { governmentRent, rentTooHigh, taxTooLow, usd } from './maths.js';
import type { Parcel } from './store.js';
import type { Flood, ListingFacts, Looked, Mismatch, Place, Rate, Records, RentFigures, Sale } from './types.js';

/**
 * The official records: free government sources that need no key. Each is looked up on its own and
 * may fail on its own. Swapped by tests only.
 */
export const sources = {
  address: 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress',
  tax: 'https://services2.arcgis.com/XVOqAjTOJ5P6ngMu/arcgis/rest/services/Parcels_Composite_NJ_WM/FeatureServer/0/query',
  rents: 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services/HUD_PDR_Small_Area_Fair_Market_Rents/FeatureServer/1/query',
  flood: 'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query',
  retryMs: 1500,
};

const found = <T>(value: T): Looked<T> => ({ state: 'found', value, at: Date.now() });
const nothing = <T>(): Looked<T> => ({ state: 'nothing', at: Date.now() });
const couldnt = <T>(why: string): Looked<T> => ({ state: 'couldnt', why, at: Date.now() });

async function getJson(url: string, params: Record<string, string>, signal: AbortSignal): Promise<any> {
  const res = await safeFetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]), timeoutMs: 25_000, headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`status ${res.status}`);
  const j: any = await res.json();
  // These services report their own errors with a normal "200 OK".
  if (!j || j.error || j.errors) throw new Error(`it answered with an error (${j?.error?.code ?? 'no code'})`);
  return j;
}

/** One look-up, tried twice. Any failure ends as "couldn't look", never as "nothing there". */
async function look<T>(name: string, why: string, signal: AbortSignal, fn: () => Promise<Looked<T>>): Promise<Looked<T>> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      signal.throwIfAborted();
      if (i) {
        // Without the address: only which source it was and what went wrong.
        console.error(`[house] ${name}:`, (e as Error).message.slice(0, 120));
        return couldnt(why);
      }
      await new Promise((r) => setTimeout(r, sources.retryMs));
      signal.throwIfAborted();
    }
  }
}

type Row = Record<string, any>;
async function rows(url: string, params: Record<string, string>, signal: AbortSignal): Promise<Row[]> {
  const j = await getJson(url, { returnGeometry: 'false', ...params, f: 'json' }, signal);
  if (!Array.isArray(j.features)) throw new Error('unexpected reply');
  return j.features.map((f: any) => f?.attributes).filter((a: any) => a && typeof a === 'object');
}

const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : null);
const year = (v: unknown) => num(v, 1600, new Date().getFullYear() + 1);

// ——— the address ———

/**
 * `towns` lists the places it could be when the same address is in more than one. `elsewhere` lists
 * where the finder has it when that isn't the town they gave, so another town's house is never used.
 */
export async function findPlace(address: string, signal: AbortSignal): Promise<{ place: Looked<Place>; towns: string[]; elsewhere: string[] }> {
  let towns: string[] = [];
  let elsewhere: string[] = [];
  const place = await look<Place>('address', 'The government’s address finder didn’t answer.', signal, async () => {
    // It knows single street numbers, not ranges such as 104-106.
    const line = address.replace(/^\s*(\d+)\s*-\s*\d+/, '$1').slice(0, 100);
    const j = await getJson(sources.address, { address: line, benchmark: 'Public_AR_Current', format: 'json' }, signal);
    const list = j.result?.addressMatches;
    if (!Array.isArray(list)) throw new Error('unexpected reply');
    const all = list.flatMap((m: any): Place[] => {
      const { zip, city, state } = m?.addressComponents ?? {};
      const lon = num(m?.coordinates?.x, -180, 180);
      const lat = num(m?.coordinates?.y, -90, 90);
      return lon === null || lat === null || !text(m.matchedAddress) ? [] : [{ address: text(m.matchedAddress)!, town: townName(text(city) ?? ''), state: text(state)?.toUpperCase() ?? '', zip: text(zip) ?? '', lat, lon }];
    });
    const zip = zipIn(address);
    const inZip = all.filter((p) => p.zip === zip);
    // Post office names can differ from the town's own, so the ZIP code is enough, and so is the name.
    const fits = inZip.length ? inZip : saysWhere(address) ? all.filter((p) => mentionsTown(address, p.town)) : all;
    const names = (ps: Place[]) => [...new Set(ps.map((p) => `${p.town}, ${p.state}`))];
    towns = names(fits);
    elsewhere = fits.length ? [] : names(all);
    return fits.length && towns.length === 1 ? found(fits[0]) : nothing();
  });
  return { place, towns: towns.length > 1 ? towns : [], elsewhere };
}

// ——— New Jersey's tax records ———

/** Everything asked for. The owner's name is in these records too, and is never requested. */
const TAX_FIELDS = 'PCL_MUN,CD_CODE,PROP_CLASS,COUNTY,MUN_NAME,PROP_LOC,NET_VALUE,LAST_YR_TX,BLDG_DESC,LAND_DESC,DEED_DATE,YR_CONSTR,SALE_PRICE,DWELL';
const SALE_FIELDS = 'PROP_LOC,DEED_DATE,SALE_PRICE,DWELL,YR_CONSTR,LAST_YR_TX';
const near = (p: Place, meters: number) => ({ geometry: `${p.lon},${p.lat}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', distance: String(meters), units: 'esriSRUnit_Meter' });

/** Turns the records' YYMMDD into YYYY-MM-DD: "241227" is 2024 and "991217" is 1999. */
export function deedDate(raw: unknown, today = new Date()): string | null {
  const m = String(raw ?? '').match(/^(\d\d)(\d\d)(\d\d)$/);
  if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31) return null;
  return `${+m[1] <= today.getFullYear() % 100 ? 20 : 19}${m[1]}-${m[2]}-${m[3]}`;
}

/** Judgement: below this a "sale" is a transfer between relatives or a tidy-up of the deed, such as $1 or $100. */
const REAL_SALE = 10_000;

function parcel(r: Row): Omit<Parcel, 'id'> {
  const homes = num(r.DWELL, 1, 99);
  const taxes = num(r.LAST_YR_TX, 1, 10_000_000);
  const built = year(r.YR_CONSTR);
  const sold = deedDate(r.DEED_DATE);
  const price = num(r.SALE_PRICE, REAL_SALE, 1e9);
  const record: Parcel['record'] = {
    address: inTitleCase(text(r.PROP_LOC) ?? ''),
    town: townName(text(r.MUN_NAME) ?? ''),
    townCode: text(r.PCL_MUN) ?? text(r.CD_CODE) ?? '',
    county: inTitleCase(text(r.COUNTY) ?? ''),
    homes,
    yearBuilt: built,
    building: text(r.BLDG_DESC),
    lot: text(r.LAND_DESC),
    taxes,
    assessed: num(r.NET_VALUE, 1, 1e10),
    lastSale: sold && price ? { date: sold, price } : null,
  };
  const about = [homes && `${homes} ${homes === 1 ? 'home' : 'homes'}`, built && `built ${built}`, taxes && `taxed ${usd(taxes)} a year`, record.lot && `lot ${record.lot}`].filter(Boolean).join(', ');
  return { label: `${record.address}, ${record.town}${about && `: ${about}`}`, record, kind: text(r.PROP_CLASS) ?? '' };
}

/** The properties that fit best. `close` when they really are at that address, and not just near misses. */
export function bestFits(all: Row[], streets: Street[]): { parcels: Parcel[]; close: boolean } {
  const scored = all.flatMap((r) => {
    const s = readStreet(text(r.PROP_LOC) ?? '');
    const fits = s ? streets.map((want) => closeness(want, s)).filter((c) => c !== null) : [];
    return fits.length ? [{ r, score: Math.min(...fits) }] : [];
  });
  const best = Math.min(...scored.map((s) => s.score));
  let fits = scored.filter((s) => s.score === best).map((s) => parcel(s.r));
  // A house with one to four homes beats a shop or a garage at the same address.
  if (fits.some((p) => p.kind === '2')) fits = fits.filter((p) => p.kind === '2');
  const parcels = [...new Map(fits.map((p) => [JSON.stringify(p), p])).values()].slice(0, 8).map((p, i) => ({ id: `p${i + 1}`, ...p }));
  return { parcels, close: best < 2 };
}

/** Judgement: how far a map point can be from the right house on a long street. */
const NEARBY_M = 120;

async function findParcels(address: string, place: Place, signal: AbortSignal): Promise<{ parcels: Parcel[]; close: boolean }> {
  const streets = [readStreet(address), readStreet(place.address)].filter((s) => s !== null);
  if (!streets.length) return { parcels: [], close: false };
  const around = await rows(sources.tax, { where: '1=1', ...near(place, NEARBY_M), outFields: TAX_FIELDS, resultRecordCount: '2000' }, signal);
  // Towns touch and repeat each other's street names, so a house over the line is only ever offered, never assumed.
  const inTown = (r: Row) => sameTown(townName(text(r.MUN_NAME) ?? ''), place.town);
  const own = around.filter(inTown);
  const fits = bestFits(own, streets);
  if (fits.close) return fits;
  const across = bestFits(around.filter((r) => !inTown(r)), streets);
  // Not close to the point, so look along the whole street, but only inside the town the point is in.
  const towns = [...new Set((own.length ? own : around).map((r) => String(r.PCL_MUN ?? r.CD_CODE ?? '')).filter((t) => /^\d{4}$/.test(t)))].slice(0, 4);
  let wider: typeof fits = { parcels: [], close: false };
  if (towns.length) {
    const { from, name } = streets.at(-1)!;
    // Letters and digits only, so an address can't change the question being asked.
    const word = name.reduce((a, b) => (b.length > a.length ? b : a)).replace(/[^A-Z0-9]/g, '');
    const where = `PCL_MUN IN (${towns.map((t) => `'${t}'`).join(',')}) AND PROP_LOC LIKE '%${from}%' AND PROP_LOC LIKE '%${word}%'`;
    wider = bestFits(await rows(sources.tax, { where, outFields: TAX_FIELDS, resultRecordCount: '500' }, signal), streets);
    // Without the town's own name on it, even an exact match has to be asked about.
    if (wider.close && own.length) return wider;
  }
  const best = [wider, across].find((x) => x.close) ?? [fits, wider, across].find((x) => x.parcels.length) ?? fits;
  return { parcels: best.parcels, close: false };
}

const SALES_M = 800;
/** Judgement: enough years to find the newest sales even though the records run well behind. */
const SALES_YEARS = 5;

async function findSales(place: Place, signal: AbortSignal): Promise<Looked<Sale[]>> {
  const yy = new Date().getFullYear() % 100;
  const two = (n: number) => String(n).padStart(2, '0');
  const where = `PROP_CLASS='2' AND DWELL IN (2,3,4) AND SALE_PRICE>100000 AND DEED_DATE>='${two(yy - SALES_YEARS)}' AND DEED_DATE<'${two(yy + 1)}'`;
  const all = await rows(sources.tax, { where, ...near(place, SALES_M), outFields: SALE_FIELDS, orderByFields: 'DEED_DATE DESC', resultRecordCount: '200' }, signal);
  const sales = all.flatMap((r): Sale[] => {
    const date = deedDate(r.DEED_DATE);
    const price = num(r.SALE_PRICE, 100_000, 1e9);
    const homes = num(r.DWELL, 2, 4);
    return date && price && homes ? [{ date, price, homes, address: inTitleCase(text(r.PROP_LOC) ?? ''), yearBuilt: year(r.YR_CONSTR), taxes: num(r.LAST_YR_TX, 1, 10_000_000) }] : [];
  });
  return sales.length ? found(sales) : nothing();
}

// ——— rents, flood map, mortgage rate ———

async function findRents(zip: string, signal: AbortSignal): Promise<Looked<RentFigures>> {
  const [r] = await rows(sources.rents, { where: `ID='${zip}'`, outFields: 'ID,FMR_NAME,SAFMR_0BR,SAFMR_1BR,SAFMR_2BR,SAFMR_3BR,SAFMR_4BR' }, signal);
  if (!r) return nothing();
  const byBeds = [0, 1, 2, 3, 4].map((b) => num(r[`SAFMR_${b}BR`], 100, 50_000));
  if (byBeds.includes(null)) throw new Error('unexpected reply');
  return found({ zip, area: text(r.FMR_NAME) ?? '', byBeds: byBeds as RentFigures['byBeds'] });
}

async function findFlood(place: Place, signal: AbortSignal): Promise<Looked<Flood>> {
  const all = await rows(
    sources.flood,
    { where: '1=1', geometry: JSON.stringify({ x: place.lon, y: place.lat, spatialReference: { wkid: 4326 } }), geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'FLD_ZONE,ZONE_SUBTY,SFHA_TF' },
    signal,
  );
  const r = all.find((x) => x.SFHA_TF === 'T') ?? all[0];
  if (!r) return nothing();
  const zone = text(r.FLD_ZONE) ?? '';
  const highRisk = r.SFHA_TF === 'T';
  const some = /0\.2 PCT/i.test(r.ZONE_SUBTY ?? '');
  const level = highRisk ? 'High flood risk. Lenders insist on flood insurance here.' : some ? 'Some flood risk, but below the level where lenders insist on flood insurance.' : zone === 'D' ? 'The government hasn’t worked out the flood risk here.' : 'Low flood risk.';
  return found({ zone, highRisk, text: `${level} This is the map at the street, so check the lot itself too.` });
}

async function findRate(): Promise<Looked<Rate>> {
  const last = (await load('MORTGAGE30US', addDays(etDate(Date.now()), -60))).filter((o) => o.value !== null).at(-1);
  if (!last) throw new Error('no recent figure');
  return found({ pct: last.value!, date: last.date });
}

// ——— all of them together ———

export interface LookedUp {
  records: Records;
  /** Set when they have to choose the right property. */
  parcels: Parcel[];
  /** The kind of property the record found says it is. */
  kind: string | null;
}

export async function lookUp(address: string, place: Looked<Place>, signal: AbortSignal): Promise<LookedUp> {
  const at = place.state === 'found' ? place.value : null;
  const inNJ = at?.state === 'NJ';
  const zip = at?.zip || zipIn(address);
  const unplaced = 'The address couldn’t be placed on the map, so this couldn’t be looked up.';
  const elsewhere = 'This only has records for New Jersey.';
  let parcels: Parcel[] = [];
  let kind: string | null = null;

  const [tax, sales, rents, flood, rate] = await Promise.all([
    !at || !inNJ
      ? couldnt<Parcel['record']>(at ? elsewhere : unplaced)
      : look<Parcel['record']>('tax', 'New Jersey’s tax records didn’t answer.', signal, async () => {
          const fits = await findParcels(address, at, signal);
          if (fits.close && fits.parcels.length === 1) {
            kind = fits.parcels[0].kind;
            return found(fits.parcels[0].record);
          }
          parcels = fits.parcels;
          return nothing();
        }),
    !at || !inNJ ? couldnt<Sale[]>(at ? elsewhere : unplaced) : look('sales', 'The records of nearby sales didn’t answer.', signal, () => findSales(at, signal)),
    zip && /^\d{5}$/.test(zip) ? look('rents', 'The government rent figures didn’t answer.', signal, () => findRents(zip, signal)) : couldnt<RentFigures>('The ZIP code isn’t known, so the rent figures couldn’t be looked up.'),
    at ? look('flood', 'The government flood map didn’t answer.', signal, () => findFlood(at, signal)) : couldnt<Flood>(unplaced),
    look('rate', 'Today’s average mortgage rate couldn’t be loaded.', signal, findRate),
  ]);
  return { records: { place, tax, sales, rents, flood, rate }, parcels, kind };
}

// ——— what doesn't add up ———

const KINDS: Record<string, string> = { '1': 'empty land', '3A': 'a farm', '3B': 'farmland', '4A': 'business property', '4B': 'industrial property', '4C': 'an apartment building with five or more homes' };
const count = (n: number) => `${n} ${n === 1 ? 'home' : 'homes'}`;

/** Compares what the listing says with the records. Code only, so nothing here is an opinion. */
export function findMismatches(facts: ListingFacts, records: Records, kind: string | null): Mismatch[] {
  const out: Mismatch[] = [];
  const tax = records.tax.state === 'found' ? records.tax.value : null;
  const says = (f: { source: string } | null) => (f?.source === 'you typed' ? 'you said' : 'the listing says');
  const homes = facts.units.length;

  if (tax?.homes && tax.homes !== homes) {
    const fewer = tax.homes < homes;
    out.push({ about: 'homes', serious: fewer, text: `The tax record says ${count(tax.homes)} and ${says(facts.homes ?? facts.units.find((u) => u.beds)?.beds ?? null)} ${homes}.${fewer ? ' An extra home may not be legal. Ask the town before counting on its rent.' : ' Ask which is right.'}` });
  }
  if (tax && kind && kind !== '2') out.push({ about: 'kind', serious: true, text: `The tax record lists this as ${KINDS[kind.toUpperCase()] ?? 'something other than a house'}, not a house with one to four homes.` });

  const place = records.place.state === 'found' ? records.place.value : null;
  if (tax && place && !sameTown(tax.town, place.town)) out.push({ about: 'town', serious: true, text: `The tax record is for ${tax.town}, and the address is in ${place.town}. The tax bill and rent rules here are ${tax.town}’s, so make sure that is right.` });

  const listed = facts.taxes?.value;
  const recorded = tax?.taxes;
  // Judgement: a year's ordinary rise is a few percent, so smaller gaps aren't worth raising.
  if (listed && recorded && Math.abs(listed - recorded) > Math.max(300, recorded * 0.1)) out.push({ about: 'taxes', serious: listed < recorded * 0.8, text: `The latest bill on the tax record is ${usd(recorded)} and ${says(facts.taxes)} ${usd(listed)}. The sums use the higher one.` });
  const price = facts.price?.value;
  if (recorded && price && taxTooLow(recorded, price)) out.push({ about: 'taxes', serious: true, text: `The tax bill of ${usd(recorded)} is very low for a ${usd(price)} house. It may be a temporary discount that ends${(listed ?? 0) > recorded ? '' : ', so the sums don’t use it'}. Ask the town what the full bill would be.` });

  const built = facts.yearBuilt?.value;
  if (built && tax?.yearBuilt && Math.abs(built - tax.yearBuilt) > 5) out.push({ about: 'year', serious: false, text: `The tax record says it was built in ${tax.yearBuilt} and ${says(facts.yearBuilt)} ${built}.` });

  if (records.rents.state === 'found') {
    const { byBeds, zip } = records.rents.value;
    facts.units.forEach((u, i) => {
      const usual = u.beds && Math.round(governmentRent(byBeds, u.beds.value));
      const tooHigh = !!u.rent && !!usual && u.rentKind === 'current' && rentTooHigh(u.rent.value, usual);
      // Judgement: a quarter above the government figure is enough to want proof.
      if (u.rent && usual && u.rent.value > usual * 1.25)
        out.push({ about: 'rent', serious: tooHigh, text: `Home ${i + 1}: ${says(u.rent)} ${usd(u.rent.value)} a month${u.rentKind === 'hoped' ? ', which is hoped for, not paid' : ''}. The government rent figure for ${zip} is ${usd(usual)} with heat and electricity. ${u.rentKind === 'hoped' ? 'It isn’t counted on.' : `${tooHigh ? 'That is over twice as much, so the sums don’t use it. ' : ''}Ask to see the lease.`}` });
    });
  }
  return out;
}
