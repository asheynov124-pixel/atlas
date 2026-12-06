// Web access for models: searching, and reading a page as plain text.
//
// Both are read-only. Reading is guarded so a model cannot use this server
// as a way into the private network it sits on: only http and https, and
// (unless the owner allows it) only public addresses, checked at the moment
// of connection so a redirect or a DNS trick cannot slip past.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import zlib from 'node:zlib';

export const ENGINES = [
  { key: 'duckduckgo', label: 'DuckDuckGo (no key needed)', needsKey: false },
  { key: 'brave', label: 'Brave Search', needsKey: true, keyHint: 'Create a key at brave.com/search/api (it starts with BSA). The free plan is enough for personal use.' },
  { key: 'tavily', label: 'Tavily', needsKey: true, keyPrefix: 'tvly-', keyHint: 'At app.tavily.com, open API Keys and copy the key that starts with tvly-' },
  { key: 'searxng', label: 'SearXNG (your own search server)', needsKey: false, needsEndpoint: true, keyHint: 'Leave blank unless your server asks for one.' },
];

const DEFAULT_ENDPOINTS = {
  duckduckgo: 'https://html.duckduckgo.com/html/',
  brave: 'https://api.search.brave.com/res/v1/web/search',
  tavily: 'https://api.tavily.com/search',
};

const AGENT = 'Mozilla/5.0 (compatible; Switchboard/1.0; personal assistant)';
const MAX_PAGE_BYTES = 3_000_000;
const MAX_REDIRECTS = 5;

export class WebError extends Error {}

// ---------------------------------------------------------------- addresses

// True for addresses that are not on the public internet: this computer,
// home and office networks, link-local (which includes cloud metadata
// services), and the reserved ranges.
export function isPrivateAddress(address) {
  const kind = net.isIP(address);
  if (kind === 4) {
    const [a, b] = address.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (kind === 6) {
    const lower = address.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) return isPrivateAddress(mapped[1]);
    return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || /^ff/.test(lower) || lower.startsWith('64:ff9b:') || lower.startsWith('2001:db8:');
  }
  return true;
}

const REFUSED = 'That address is on a private network, and this app does not let models read private addresses. The owner can allow it under Settings > Web.';

// A DNS lookup that refuses private results. Because the connection is made
// to exactly the address checked here, a name cannot resolve to a public
// address for the check and a private one for the connection.
function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const bad = addresses.find((a) => isPrivateAddress(a.address));
    if (bad) return callback(Object.assign(new WebError(REFUSED), { code: 'EPRIVATE' }));
    return options.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family);
  });
}

// ---------------------------------------------------------------- fetching

function fetchOnce(url, { method = 'GET', headers = {}, body, signal, allowPrivate, timeoutMs = 20_000 }) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!allowPrivate && net.isIP(host) && isPrivateAddress(host)) return reject(new WebError(REFUSED));
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      url,
      {
        method,
        headers: { 'User-Agent': AGENT, Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,text/plain;q=0.8,*/*;q=0.5', 'Accept-Language': 'en', 'Accept-Encoding': 'gzip, deflate, br', ...headers },
        signal,
        timeout: timeoutMs,
        ...(allowPrivate ? {} : { lookup: guardedLookup }),
      },
      (res) => {
        const chunks = [];
        let size = 0;
        let stream = res;
        const encoding = (res.headers['content-encoding'] || '').toLowerCase();
        if (encoding === 'gzip') stream = res.pipe(zlib.createGunzip());
        else if (encoding === 'deflate') stream = res.pipe(zlib.createInflate());
        else if (encoding === 'br') stream = res.pipe(zlib.createBrotliDecompress());
        stream.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_PAGE_BYTES) {
            // Enough to read; the rest is dropped.
            res.destroy();
            return;
          }
          chunks.push(chunk);
        });
        const finish = () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), cut: size > MAX_PAGE_BYTES });
        stream.on('end', finish);
        stream.on('close', finish);
        stream.on('error', (err) => (chunks.length ? finish() : reject(err)));
      },
    );
    req.on('timeout', () => req.destroy(new WebError('The site took too long to answer.')));
    req.on('error', (err) => reject(err.code === 'EPRIVATE' ? new WebError(REFUSED) : err));
    if (body) req.write(body);
    req.end();
  });
}

function parseUrl(text) {
  let url;
  try {
    url = new URL(String(text).trim());
  } catch {
    throw new WebError('That is not a complete web address. It should start with https://');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new WebError('Only http and https addresses can be read.');
  if (url.username || url.password) throw new WebError('Addresses with a user name or password in them are not read.');
  return url;
}

async function fetchFollowing(startUrl, options) {
  let url = parseUrl(startUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchOnce(url, options);
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      // Each hop is parsed and checked again from scratch.
      url = parseUrl(new URL(res.headers.location, url).href);
      continue;
    }
    return { ...res, url: url.href };
  }
  throw new WebError('The site kept redirecting.');
}

function friendly(err) {
  if (err instanceof WebError) return err;
  if (err.name === 'AbortError') return err;
  const reasons = { ENOTFOUND: 'No site answers at that address.', ECONNREFUSED: 'The site refused the connection.', ECONNRESET: 'The site dropped the connection.', CERT_HAS_EXPIRED: 'The site’s security certificate has expired.' };
  return new WebError(reasons[err.code] || `The site could not be reached (${err.code || err.message}).`);
}

// ---------------------------------------------------------------- HTML to text

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™', middot: '·', bull: '•', laquo: '«', raquo: '»', deg: '°', euro: '€', pound: '£' };

export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (whole, name) => {
    if (name[0] === '#') {
      const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

// A page's readable text: headings, paragraphs, lists and table rows, with
// scripts, styling, navigation and forms left out.
export function htmlToText(html) {
  const title = decodeEntities((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '').replace(/\s+/g, ' ').trim());
  let body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|head|nav|footer|form|button|select)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  // Prefer the main content when the page marks it.
  const main = /<(main|article)\b[^>]*>([\s\S]*)<\/\1\s*>/i.exec(body);
  if (main && main[2].replace(/<[^>]+>/g, '').trim().length > 400) body = main[2];
  body = body
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n\n${'#'.repeat(Number(n))} `)
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(td|th)\s*>/gi, ' | ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|h[1-6]|ul|ol|table|tr|blockquote|pre|header|main|figure|figcaption|dd|dt)\s*>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');
  const text = decodeEntities(body)
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text };
}

// ---------------------------------------------------------------- reading a page

export async function readPage(address, { signal, allowPrivate = false, maxChars = 40_000 } = {}) {
  let res;
  try {
    res = await fetchFollowing(address, { signal, allowPrivate });
  } catch (err) {
    throw friendly(err);
  }
  if (res.status >= 400) throw new WebError(`The site answered with an error (HTTP ${res.status}).`);
  const type = String(res.headers['content-type'] || '').toLowerCase();
  let title = '';
  let text;
  if (/pdf/.test(type) || res.body.subarray(0, 4).toString('latin1') === '%PDF') {
    throw new WebError('That address is a PDF, which this tool cannot read. The owner can download it and attach it to the conversation instead.');
  } else if (/html|xml/.test(type) || /^\s*<(!doctype|html)/i.test(res.body.subarray(0, 200).toString('utf8'))) {
    ({ title, text } = htmlToText(res.body.toString('utf8')));
  } else if (/^text\/|json|javascript|csv|markdown|yaml/.test(type) || !type) {
    text = res.body.toString('utf8');
  } else {
    throw new WebError(`That address holds a kind of file this tool cannot read (${type.split(';')[0]}).`);
  }
  if (!text.trim()) throw new WebError('The page had no readable text. It may need a browser to show its content.');
  const cut = res.cut || text.length > maxChars;
  return { url: res.url, title, text: text.slice(0, maxChars), cut };
}

// ---------------------------------------------------------------- searching

function clean(text) {
  return decodeEntities(String(text || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

// DuckDuckGo's plain HTML results page. Result links pass through a
// redirect that carries the real address in its `uddg` parameter.
export function parseDuckDuckGo(html) {
  const results = [];
  const blocks = html.split(/<div[^>]+class="[^"]*\bresult\b[^"]*"/i).slice(1);
  for (const block of blocks) {
    const link = /<a[^>]+class="[^"]*\bresult__a\b[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block) || /<a[^>]+href="([^"]+)"[^>]*class="[^"]*\bresult__a\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
    if (!link) continue;
    let url = decodeEntities(link[1]);
    const wrapped = /[?&]uddg=([^&]+)/.exec(url);
    if (wrapped) url = decodeURIComponent(wrapped[1]);
    if (url.startsWith('//')) url = `https:${url}`;
    if (!/^https?:\/\//i.test(url) || /duckduckgo\.com\/y\.js/.test(url)) continue;
    const snippet = /class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/(a|div|span)>/i.exec(block);
    results.push({ title: clean(link[2]), url, snippet: clean(snippet?.[1]) });
  }
  return results;
}

export async function webSearch(query, { engine = 'duckduckgo', apiKey = '', endpoint = '', count = 8, signal, allowPrivate = false } = {}) {
  const base = endpoint || DEFAULT_ENDPOINTS[engine];
  if (!base) throw new WebError(engine === 'searxng' ? 'No search server address is set. Add one under Settings > Web.' : 'No search service is set up. Choose one under Settings > Web.');
  // The owner chose this address, so it may be on their own network.
  const options = { signal, allowPrivate: allowPrivate || Boolean(endpoint) };
  let res;
  try {
    if (engine === 'brave') {
      if (!apiKey) throw new WebError('Brave Search needs an API key. Add it under Settings > Web.');
      res = await fetchFollowing(`${base}?q=${encodeURIComponent(query)}&count=${count}`, { ...options, headers: { 'X-Subscription-Token': apiKey, Accept: 'application/json' } });
    } else if (engine === 'tavily') {
      if (!apiKey) throw new WebError('Tavily needs an API key. Add it under Settings > Web.');
      res = await fetchFollowing(base, { ...options, method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, max_results: count }) });
    } else if (engine === 'searxng') {
      res = await fetchFollowing(`${base.replace(/\/+$/, '').replace(/\/search$/, '')}/search?q=${encodeURIComponent(query)}&format=json`, { ...options, headers: { Accept: 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) } });
    } else {
      res = await fetchFollowing(`${base}?q=${encodeURIComponent(query)}`, options);
    }
  } catch (err) {
    throw friendly(err);
  }
  if (res.status === 401 || res.status === 403) {
    // Pass on the service's own words when it gives any; they often say exactly what is wrong.
    let said = '';
    try {
      const data = JSON.parse(res.body.toString('utf8'));
      said = [data.detail?.error, data.detail, data.error?.detail, data.error?.message, data.error, data.message].find((x) => typeof x === 'string') || '';
    } catch {
      // Not JSON; nothing to pass on.
    }
    throw new WebError(`The search service refused the key${said ? ` (it said: ${said.slice(0, 200)})` : ''}. Check it under Settings > Web.`);
  }
  if (res.status === 429) throw new WebError('The search service says too many searches were made. Wait a little, or use another search service under Settings > Web.');
  if (res.status >= 400) throw new WebError(`The search service answered with an error (HTTP ${res.status}).`);

  const text = res.body.toString('utf8');
  let results;
  if (engine === 'duckduckgo') {
    results = parseDuckDuckGo(text);
    if (!results.length && /anomaly|captcha|unusual traffic/i.test(text)) {
      throw new WebError('DuckDuckGo is refusing automated searches from this computer right now. Add a Brave or Tavily key under Settings > Web for dependable search.');
    }
  } else {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new WebError('The search service sent back something that was not search results.');
    }
    const rows = engine === 'brave' ? data.web?.results || [] : data.results || [];
    results = rows.map((r) => ({ title: clean(r.title), url: String(r.url || ''), snippet: clean(r.description || r.content || r.snippet) }));
  }
  return results.filter((r) => /^https?:\/\//i.test(r.url)).slice(0, count);
}
