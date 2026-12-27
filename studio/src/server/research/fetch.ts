import dns from 'node:dns/promises';
import net from 'node:net';
import os from 'node:os';
import { parseHTML } from 'linkedom';
import { Readability } from '@mozilla/readability';

/**
 * Fetch a URL and return clean readable text. Hardened for a server that sits on a home
 * network: refuses private/loopback/link-local addresses at every redirect hop (SSRF), caps
 * size and time, and extracts text from HTML (Readability) and PDFs.
 */
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) AtlasStudio/0.1 Safari/537.36';
const MAX_BYTES = 8 * 1024 * 1024;
/** A page of nothing but tags can need gigabytes to lay out, so past this many the words are taken without laying it out. */
const MAX_TAGS = 100_000;
/** The longest one page may take from start to finish, so a site that sends a byte a second can't hold everything up. */
export const timing = { pageMs: 40_000 };

/** This machine's own addresses, which can be public ones on a cloud server. */
const isOwn = (ip: string) => Object.values(os.networkInterfaces()).some((l) => l?.some((a) => a.address === ip));
export const refused = (ip: string) => isPrivate(ip) || isOwn(ip);

function isPrivate(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  // One spelling for every address, then look inside the two kinds that carry an IPv4 address.
  const v = new URL(`http://[${ip.replace(/%.*/, '')}]`).hostname.slice(1, -1);
  const v4 = v.match(/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)?.slice(1).map((h) => parseInt(h, 16));
  if (v4) return isPrivate(v4.flatMap((n) => [n >> 8, n & 255]).join('.'));
  // Public IPv6 addresses all start with 2 or 3; 2002: is an old way of wrapping an IPv4 one.
  return !/^[23][0-9a-f]{3}:/.test(v) || v.startsWith('2002:');
}

export async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`Not a valid URL: ${raw}`);
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http(s) URLs can be fetched');
  if (process.env.ATLAS_ALLOW_PRIVATE_FETCH === '1') return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => refused(a.address))) {
    throw new Error(`Blocked: ${u.hostname} resolves to a private network address`);
  }
  return u;
}

export async function safeFetch(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  let current = url;
  for (let hop = 0; hop < 6; hop++) {
    await assertPublicUrl(current);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 20_000);
    const signal = init.signal ? AbortSignal.any([init.signal, ctrl.signal]) : ctrl.signal;
    try {
      const res = await fetch(current, {
        ...init,
        redirect: 'manual',
        signal,
        headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/pdf,application/json;q=0.9,*/*;q=0.8', ...(init.headers ?? {}) },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        current = new URL(res.headers.get('location')!, current).toString();
        continue;
      }
      return res;
    } finally {
      clearTimeout(t);
    }
  }
  throw new Error('Too many redirects');
}

async function readCapped(res: Response): Promise<Buffer> {
  const reader = res.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BYTES) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export interface Page {
  url: string;
  finalUrl: string;
  title: string;
  text: string;
  byline?: string;
  published?: string;
  siteName?: string;
  contentType: string;
}

function metaContent(doc: any, names: string[]): string | undefined {
  for (const n of names) {
    const el = doc.querySelector(`meta[property="${n}"], meta[name="${n}"], meta[itemprop="${n}"]`);
    const v = el?.getAttribute('content');
    if (v) return v;
  }
  return undefined;
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—' };
/** One pass from start to end, so no page can make it slow. */
export function justWords(html: string): string {
  const out: string[] = [];
  for (let at = 0; at < html.length; ) {
    const open = html.indexOf('<', at);
    const close = open < 0 ? -1 : html.indexOf('>', open);
    out.push(html.slice(at, open < 0 ? undefined : open));
    if (close < 0) break;
    const tag = html.slice(open + 1, open + 12).match(/^\/?[a-z0-9]+/i)?.[0].toLowerCase() ?? '';
    out.push(/^\/?(p|div|br|li|tr|h[1-6]|section|article)$/.test(tag) ? '\n' : ' ');
    const end = /^(script|style|noscript)$/.test(tag) ? html.indexOf(`</${tag}`, close) : close + 1;
    if (end < 0) break;
    at = end;
  }
  return out.join('').replace(/&(?:#(\d{1,6})|([a-z]{2,6}));/gi, (all, n, name) => (n ? String.fromCodePoint(Math.min(Number(n), 0x10ffff)) : (ENTITIES[name.toLowerCase()] ?? all)));
}
const tidy = (text: string) => text.replace(/[ \t]{2,}/g, ' ').replace(/[ \t]\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

export function htmlToText(html: string, url: string): Omit<Page, 'url' | 'finalUrl' | 'contentType'> {
  let tags = 0;
  for (let at = html.indexOf('<'); at >= 0 && tags <= MAX_TAGS; at = html.indexOf('<', at + 1)) tags++;
  if (tags > MAX_TAGS) return { title: tidy(justWords(html.match(/<title[^<>]*>([^<]*)/i)?.[1] ?? '')) || url, text: tidy(justWords(html)) };
  const { document } = parseHTML(html);
  const title = document.querySelector('title')?.textContent?.trim() ?? url;
  const published = metaContent(document, ['article:published_time', 'datePublished', 'date', 'dc.date', 'citation_publication_date', 'og:updated_time']);
  const siteName = metaContent(document, ['og:site_name', 'application-name']);
  let text = '';
  let byline: string | undefined;
  try {
    const article = new Readability(document as any, { charThreshold: 200 }).parse();
    if (article?.textContent && article.textContent.trim().length > 300) {
      text = article.textContent;
      byline = article.byline ?? undefined;
    }
  } catch {
    /* fall back below */
  }
  if (!text) {
    const { document: d2 } = parseHTML(html);
    d2.querySelectorAll('script,style,noscript,nav,footer,header,svg,form').forEach((n: any) => n.remove());
    text = d2.body?.textContent ?? '';
  }
  return { title, text: tidy(text), byline, published, siteName };
}

async function pdfToText(buf: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: true });
  return (Array.isArray(text) ? text.join('\n\n') : text).replace(/\n{3,}/g, '\n\n');
}

export async function fetchPage(url: string, signal?: AbortSignal): Promise<Page> {
  const limit = AbortSignal.timeout(timing.pageMs);
  const res = await safeFetch(url, { signal: signal ? AbortSignal.any([signal, limit]) : limit, timeoutMs: 25_000 });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const ct = res.headers.get('content-type') ?? '';
  const buf = await readCapped(res);
  const finalUrl = res.url || url;
  if (ct.includes('pdf') || url.toLowerCase().endsWith('.pdf')) {
    const text = await pdfToText(buf);
    return { url, finalUrl, title: decodeURIComponent(finalUrl.split('/').pop() ?? 'PDF'), text, contentType: 'application/pdf' };
  }
  const body = buf.toString('utf8');
  if (ct.includes('html') || /^\s*<(!doctype|html)/i.test(body)) {
    return { url, finalUrl, contentType: 'text/html', ...htmlToText(body, finalUrl) };
  }
  if (ct.includes('json')) {
    let pretty = body;
    try {
      pretty = JSON.stringify(JSON.parse(body), null, 2);
    } catch {
      /* raw */
    }
    return { url, finalUrl, title: finalUrl, text: pretty, contentType: 'application/json' };
  }
  return { url, finalUrl, title: finalUrl, text: body, contentType: ct || 'text/plain' };
}
