import type { Tool } from '../loop.js';
import { search, SOURCE_PACKS } from '../../research/search.js';
import { fetchPage } from '../../research/fetch.js';
import { truncate } from '../../util.js';

export function webTools(): Tool[] {
  return [
    {
      readOnly: true,
      def: {
        name: 'web_search',
        description:
          'Search the web (and specialised sources). Returns titles, URLs and snippets. Use `pack` for academic papers, case law, news or code.',
        schema: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            pack: { type: 'string', enum: Object.keys(SOURCE_PACKS) },
            recency_days: { type: 'integer', description: 'Only results from the last N days (where supported)' },
            max: { type: 'integer' },
          },
          required: ['query'],
        },
      },
      async run({ query, pack, recency_days, max }, ctx) {
        const results = await search(query, pack ?? 'web', { max: Math.min(max ?? 8, 15), recencyDays: recency_days, signal: ctx.signal });
        if (!results.length) return 'No results.';
        return {
          content: results
            .slice(0, max ?? 10)
            .map((r, i) => `[${i + 1}] ${r.title}\n${r.url}${r.published ? `\n(${r.published})` : ''}\n${r.snippet}`)
            .join('\n\n'),
          display: { kind: 'search', query, results: results.slice(0, 10).map((r) => ({ title: r.title, url: r.url, source: r.source })) },
        };
      },
    },
    {
      readOnly: true,
      def: {
        name: 'fetch_url',
        description: 'Fetch a web page or PDF and return its readable text. Use `offset` to read further into long documents.',
        schema: {
          type: 'object',
          properties: { url: { type: 'string' }, offset: { type: 'integer' } },
          required: ['url'],
        },
      },
      async run({ url, offset }, ctx) {
        const page = await fetchPage(url, ctx.signal);
        const start = Math.max(0, offset ?? 0);
        const chunk = page.text.slice(start, start + 24_000);
        const more = page.text.length > start + 24_000 ? `\n\n[${page.text.length - start - 24_000} more characters — call again with offset ${start + 24_000}]` : '';
        return {
          content: `# ${page.title}\nURL: ${page.finalUrl}${page.published ? `\nPublished: ${page.published}` : ''}\n\n${truncate(chunk, 24_000)}${more}`,
          display: { kind: 'page', url: page.finalUrl, title: page.title },
        };
      },
    },
  ];
}
