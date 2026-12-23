import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-mkt-'));
process.env['ATLAS_DATA_DIR'] = dir;
process.env['ATLAS_AUTH'] = 'off';

const { ensureDirs } = await import('../src/server/config.ts');
const { db } = await import('../src/server/db.ts');
const { buildTemplateQueries, keywords, rankRepos } = await import('../src/server/marketplace/query.ts');
const { extractZip, safeEntryPath, filterListing } = await import('../src/server/marketplace/zip.ts');
const { findSkills } = await import('../src/server/marketplace/skills.ts');
const { parseRegistry, configFromRegistry, parseMcpJson, configFromReadme, materialize } = await import('../src/server/marketplace/mcp.ts');
const { parseRepoUrl } = await import('../src/server/marketplace/github.ts');
const { pickAppDir, detectFramework } = await import('../src/server/marketplace/templates.ts');
const { parseMarketplace, resolvePluginSource } = await import('../src/server/marketplace/plugins.ts');
const { agentFromMarkdown, installAgent, agentTemplates } = await import('../src/server/marketplace/agents.ts');
const { detectType } = await import('../src/server/marketplace/catalog.ts');

before(() => {
  ensureDirs();
  db();
});

test('query building keeps intent words, adds facets and qualifiers', () => {
  assert.deepEqual(keywords('I want a dark SaaS dashboard with charts please'), ['dark', 'saas', 'dashboard', 'charts']);
  const qs = buildTemplateQueries('dark SaaS dashboard with charts', { styling: 'tailwind', framework: 'react' });
  assert.ok(qs.length >= 2 && qs.length <= 3);
  assert.match(qs[0], /^dark saas dashboard charts react tailwind in:name,description,topics stars:>20 archived:false fork:false$/);
  assert.ok(qs[1].includes('template') && qs[1].includes('in:name,description,readme'));
  assert.ok(qs.some((q) => /topic:(saas|dashboard)-template/.test(q)));
  assert.equal(buildTemplateQueries('', {})[0], 'template stars:>200 archived:false fork:false');
  assert.ok(buildTemplateQueries('portfolio', { framework: 'html' })[0].includes('language:HTML'));
});

test('ranking prefers coverage and popularity', () => {
  const r = rankRepos(
    [
      { name: 'misc', description: 'unrelated', stars: 50000, updatedAt: new Date().toISOString() },
      { name: 'saas-dashboard', description: 'dark dashboard with charts', stars: 800, updatedAt: new Date().toISOString() },
    ],
    'dark dashboard charts',
  );
  assert.equal(r[0].name, 'saas-dashboard');
});

test('zip extraction strips the top folder and rejects traversal', () => {
  const zip = zipSync({
    'owner-repo-abc123/package.json': strToU8('{"name":"x","dependencies":{"react":"^19","vite":"^8"}}'),
    'owner-repo-abc123/index.html': strToU8('<div id=root></div>'),
    'owner-repo-abc123/src/App.tsx': strToU8('export default () => null'),
    'owner-repo-abc123/node_modules/left-pad/index.js': strToU8('nope'),
    'owner-repo-abc123/package-lock.json': strToU8('{}'),
    'owner-repo-abc123/../../evil.sh': strToU8('rm -rf /'),
    'owner-repo-abc123/public/big.png': new Uint8Array(2 * 1024 * 1024),
  });
  const r = extractZip(zip);
  assert.deepEqual(Object.keys(r.files).sort(), ['index.html', 'package.json', 'src/App.tsx']);
  assert.equal(r.rejected.length, 1);
  assert.ok(r.skipped.some((s) => s.includes('node_modules')));
  assert.ok(r.skipped.some((s) => s.includes('lockfile')));
  assert.ok(r.skipped.some((s) => s.includes('big.png')));
});

test('zip extraction can re-root to a sub-directory and enforces limits', () => {
  const zip = zipSync({
    'top/apps/web/index.html': strToU8('x'),
    'top/apps/web/src/main.tsx': strToU8('y'),
    'top/packages/ui/a.ts': strToU8('z'),
  });
  const r = extractZip(zip, { subdir: 'apps/web' });
  assert.deepEqual(Object.keys(r.files).sort(), ['index.html', 'src/main.tsx']);
  const many: Record<string, Uint8Array> = {};
  for (let i = 0; i < 20; i++) many[`t/f${i}.txt`] = strToU8('a');
  const capped = extractZip(zipSync(many), { maxFiles: 5 });
  assert.equal(Object.keys(capped.files).length, 5);
  assert.ok(capped.truncated);
});

test('safeEntryPath', () => {
  assert.equal(safeEntryPath('a/./b/c.txt'), 'a/b/c.txt');
  assert.equal(safeEntryPath('../x'), null);
  assert.equal(safeEntryPath('/etc/passwd'), null);
  assert.equal(safeEntryPath('C:\\Windows\\x'), null);
  assert.equal(safeEntryPath('a\\..\\..\\b'), null);
});

test('SKILL.md discovery from a tree listing (multi-skill repo)', () => {
  const tree = [
    { path: 'README.md', size: 10 },
    { path: 'skills/pdf/SKILL.md', size: 100 },
    { path: 'skills/pdf/forms.md', size: 50 },
    { path: 'skills/pdf/scripts/fill.py', size: 80 },
    { path: 'skills/docx/SKILL.md', size: 100 },
    { path: 'skills/docx/ooxml/schema.xsd', size: 300 },
    { path: 'node_modules/x/SKILL.md', size: 1 },
  ];
  const s = findSkills(tree);
  assert.deepEqual(s.map((x) => x.dir).sort(), ['skills/docx', 'skills/pdf']);
  const pdf = s.find((x) => x.dir === 'skills/pdf')!;
  assert.deepEqual(pdf.files.map((f) => f.path).sort(), ['skills/pdf/SKILL.md', 'skills/pdf/forms.md', 'skills/pdf/scripts/fill.py']);
  assert.deepEqual(findSkills(tree, 'skills/docx').map((x) => x.dir), ['skills/docx']);
  // Root skill whose folder also contains nested skills: nested files are excluded.
  const root = findSkills([
    { path: 'SKILL.md', size: 1 },
    { path: 'ref.md', size: 1 },
    { path: 'sub/SKILL.md', size: 1 },
    { path: 'sub/x.md', size: 1 },
  ]).find((x) => x.dir === '')!;
  assert.deepEqual(root.files.map((f) => f.path).sort(), ['SKILL.md', 'ref.md']);
});

const REGISTRY_SAMPLE = {
  servers: [
    {
      server: {
        name: 'com.example/remote-fs',
        description: 'Remote filesystem',
        repository: { url: 'https://github.com/example/mcp-servers', source: 'github', subfolder: 'remote-fs' },
        version: '0.1.2',
        packages: [
          {
            registryType: 'npm',
            identifier: 'remote-fs-mcp',
            version: '0.1.2',
            runtimeHint: 'npx',
            transport: { type: 'stdio' },
            runtimeArguments: [{ type: 'positional', value: '-y' }],
            environmentVariables: [
              { name: 'BUCKET', isRequired: true, description: 'Bucket' },
              { name: 'PRIVATE_KEY', isSecret: true },
            ],
          },
        ],
      },
      _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: false } },
    },
    {
      server: { name: 'com.example/remote-fs', version: '0.1.3', packages: [{ registryType: 'npm', identifier: 'remote-fs-mcp', version: '0.1.3', transport: { type: 'stdio' } }] },
      _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } },
    },
    {
      server: { name: 'ai.example/hosted', version: '1.0.0', remotes: [{ type: 'streamable-http', url: 'https://mcp.example.ai/mcp', headers: [{ name: 'Authorization', value: 'Bearer {API_KEY}', isRequired: true, isSecret: true }] }] },
      _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } },
    },
    { server: { name: 'py/thing', version: '2.0.0', packages: [{ registryType: 'pypi', identifier: 'mcp-thing', version: '2.0.0', transport: { type: 'stdio' } }] }, _meta: {} },
  ],
  metadata: { nextCursor: 'abc', count: 4 },
};

test('registry parsing keeps the latest version and derives configs', () => {
  const { servers, nextCursor } = parseRegistry(REGISTRY_SAMPLE);
  assert.equal(nextCursor, 'abc');
  assert.equal(servers.length, 3);
  const fs1 = servers.find((s) => s.name === 'com.example/remote-fs')!;
  assert.equal(fs1.version, '0.1.3');
  const c1 = configFromRegistry(fs1)!;
  assert.deepEqual([c1.command, ...c1.args!], ['npx', '-y', 'remote-fs-mcp@0.1.3']);
  const old = configFromRegistry(parseRegistry({ servers: [REGISTRY_SAMPLE.servers[0]] }).servers[0])!;
  assert.deepEqual(old.inputs.map((i) => [i.name, !!i.required, !!i.secret]), [
    ['BUCKET', true, false],
    ['PRIVATE_KEY', false, true],
  ]);
  const hosted = configFromRegistry(servers.find((s) => s.name === 'ai.example/hosted')!)!;
  assert.equal(hosted.transport, 'http');
  assert.equal(hosted.headers!.Authorization, 'Bearer ${API_KEY}');
  assert.deepEqual(hosted.inputs.map((i) => i.name), ['API_KEY']);
  const m = materialize(hosted, { API_KEY: 'k123' });
  assert.equal(m.headers.Authorization, 'Bearer k123');
  assert.throws(() => materialize(hosted, {}), /Missing required value/);
  const py = configFromRegistry(servers.find((s) => s.name === 'py/thing')!)!;
  assert.deepEqual([py.command, ...py.args!], ['uvx', 'mcp-thing@2.0.0']);
  const mat = materialize(old, { BUCKET: 'b', PRIVATE_KEY: 's' });
  assert.deepEqual(mat.env, { BUCKET: 'b', PRIVATE_KEY: 's' });
});

test('.mcp.json and README config derivation', () => {
  const remote = parseMcpJson(JSON.stringify({ github: { type: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: 'Bearer ${GITHUB_PERSONAL_ACCESS_TOKEN}' } } }));
  assert.equal(remote[0].name, 'github');
  assert.deepEqual(remote[0].config.inputs.map((i) => [i.name, i.secret]), [['GITHUB_PERSONAL_ACCESS_TOKEN', true]]);
  const local = parseMcpJson(JSON.stringify({ mcpServers: { db: { command: 'npx', args: ['-y', 'pg-mcp', '${DATABASE_URL}'], env: { API_KEY: '<YOUR_KEY>', MODE: 'ro' } } } }));
  assert.equal(local[0].config.command, 'npx');
  assert.deepEqual(local[0].config.inputs.map((i) => i.name).sort(), ['API_KEY', 'DATABASE_URL']);
  const out = materialize(local[0].config, { API_KEY: 'x', DATABASE_URL: 'postgres://u@h/db' });
  assert.deepEqual(out.args, ['-y', 'pg-mcp', 'postgres://u@h/db']);
  assert.equal(out.env.MODE, 'ro');
  const md = 'Install:\n```json\n{\n  "mcpServers": {\n    "weather": { "command": "uvx", "args": ["weather-mcp"], // comment\n    }\n  }\n}\n```';
  assert.deepEqual(configFromReadme(md)!.config.args, ['weather-mcp']);
  assert.deepEqual(configFromReadme('Run `npx -y @acme/mcp-server` to start')!.config.args, ['-y', '@acme/mcp-server']);
});

test('GitHub URL parsing validates names and paths', () => {
  assert.deepEqual(parseRepoUrl('https://github.com/anthropics/skills/tree/main/skills/pdf'), { owner: 'anthropics', repo: 'skills', ref: 'main', path: 'skills/pdf' });
  assert.deepEqual(parseRepoUrl('satnaing/shadcn-admin'), { owner: 'satnaing', repo: 'shadcn-admin', ref: undefined, path: undefined });
  assert.equal(parseRepoUrl('git@github.com:a/b.git').repo, 'b');
  assert.throws(() => parseRepoUrl('https://gitlab.com/a/b'));
  assert.throws(() => parseRepoUrl('https://github.com/a/b/tree/main/../../etc'));
});

test('monorepo app dir and framework detection', () => {
  const paths = ['package.json', 'pnpm-workspace.yaml', 'apps/web/package.json', 'apps/web/index.html', 'apps/web/vite.config.ts', 'apps/web/src/main.tsx', 'packages/ui/package.json', 'packages/ui/src/index.ts', 'examples/demo/index.html'];
  assert.equal(pickAppDir(paths), 'apps/web');
  assert.equal(pickAppDir(['package.json', 'index.html', 'vite.config.ts', 'src/App.tsx']), '');
  assert.equal(detectFramework(JSON.stringify({ dependencies: { next: '15', react: '19' } }), []).previewable, false);
  assert.equal(detectFramework(JSON.stringify({ dependencies: { react: '19' }, devDependencies: { vite: '8' } }), []).framework, 'Vite + React');
  assert.equal(detectFramework(undefined, ['index.html']).framework, 'Static HTML');
  const listing = filterListing(paths.map((p) => ({ path: p, size: 10 })), { subdir: 'apps/web' });
  assert.deepEqual(listing.keep.map((k) => k.path).sort(), ['apps/web/index.html', 'apps/web/package.json', 'apps/web/src/main.tsx', 'apps/web/vite.config.ts']);
});

test('plugin marketplace parsing resolves sources', () => {
  const mp = { owner: 'anthropics', repo: 'claude-plugins-official', ref: 'main' };
  const items = parseMarketplace(
    {
      plugins: [
        { name: 'a', description: 'local', source: './plugins/a' },
        { name: 'b', source: { source: 'url', url: 'https://github.com/acme/b-plugin.git' } },
        { name: 'c', source: { source: 'git-subdir', url: 'https://github.com/acme/mono.git', path: 'plugins/c' } },
        { name: 'd', source: { source: 'github', repo: 'acme/d' } },
        { name: 'e', source: './../escape' },
        { name: 'f', source: { source: 'url', url: 'https://gitlab.com/x/y.git' } },
        { name: 'docs', source: './', skills: ['./skills/pdf', './skills/docx'] },
      ],
    },
    mp,
  );
  assert.deepEqual(
    items.map((i) => [i.name, i.pluginSource!.owner, i.pluginSource!.repo, i.pluginSource!.path ?? '']),
    [
      ['a', 'anthropics', 'claude-plugins-official', 'plugins/a'],
      ['b', 'acme', 'b-plugin', ''],
      ['c', 'acme', 'mono', 'plugins/c'],
      ['d', 'acme', 'd', ''],
      ['docs', 'anthropics', 'claude-plugins-official', ''],
    ],
  );
  assert.deepEqual(items.find((i) => i.name === 'docs')!.topics, ['skills/pdf', 'skills/docx']);
  assert.equal(resolvePluginSource('./../x', mp), null);
});

test('type detection from a tree', () => {
  const t = (ps: string[]) => ps.map((p) => ({ path: p, size: 1 }));
  assert.equal(detectType(t(['.claude-plugin/plugin.json', 'skills/x/SKILL.md'])), 'plugin');
  assert.equal(detectType(t(['SKILL.md', 'scripts/a.py'])), 'skill');
  assert.equal(detectType(t(['agents/reviewer.md', 'README.md'])), 'agent');
  assert.equal(detectType(t(['package.json', 'src/server.ts', 'README.md'])), 'mcp');
  assert.equal(detectType(t(['package.json', 'index.html', 'src/App.tsx'])), 'template');
});

test('Claude Code sub-agent conversion and template storage', async () => {
  const md = '---\nname: code-reviewer\ndescription: Reviews code for bugs\ntools: Read, Grep, Bash, WebFetch\nmodel: opus\n---\nYou are a strict reviewer.';
  const a = agentFromMarkdown(md, 'https://github.com/x/y/blob/main/agents/code-reviewer.md')!;
  assert.equal(a.name, 'Code Reviewer');
  assert.deepEqual(a.tools.sort(), ['code', 'files', 'web']);
  assert.equal(a.model, 'anthropic:claude-opus-5-5');
  assert.equal(agentFromMarkdown('no front matter'), null);
  const r = await installAgent(a);
  assert.ok(r.templateId);
  assert.equal(agentTemplates()[0].name, 'Code Reviewer');
});

const NET = process.env.ATLAS_NET_TESTS === '1';

test('live: GitHub repository search parses', { skip: !NET }, async () => {
  const { search } = await import('../src/server/marketplace/catalog.ts');
  const r = await search('template', 'admin dashboard', { styling: 'tailwind' });
  assert.ok(r.items.length > 0);
  assert.ok(r.items[0].owner && r.items[0].repo && typeof r.items[0].stars === 'number');
});

test('live: MCP registry search parses', { skip: !NET }, async () => {
  const { searchRegistry, registryToItem } = await import('../src/server/marketplace/mcp.ts');
  const r = await searchRegistry('filesystem', 10);
  assert.ok(r.servers.length > 0);
  const items = r.servers.map(registryToItem);
  assert.ok(items.some((i) => i.mcp && (i.mcp.command || i.mcp.url)));
});

test('live: install a template from GitHub', { skip: !NET }, async () => {
  const { install } = await import('../src/server/marketplace/catalog.ts');
  const res: any = await install({ type: 'template', url: 'https://github.com/dan5py/react-vite-shadcn-ui' });
  assert.ok(res.projectId);
  const { projectDir } = await import('../src/server/builder/projects.ts');
  assert.ok(fs.existsSync(path.join(projectDir(res.projectId), 'package.json')));
  assert.ok(!fs.existsSync(path.join(projectDir(res.projectId), 'node_modules')));
});

test('routes: installed listing, validation and skill toggling', async () => {
  const { router } = await import('../src/server/routes/marketplace.ts');
  const { paths } = await import('../src/server/config.ts');
  fs.mkdirSync(path.join(paths.skills, 'hand-made'), { recursive: true });
  fs.writeFileSync(path.join(paths.skills, 'hand-made', 'SKILL.md'), '---\nname: hand-made\ndescription: A local skill\n---\nDo things.');
  let r = await router.request('/installed');
  let j: any = await r.json();
  assert.equal(r.status, 200);
  assert.ok(j.skills.some((s: any) => s.dir === 'hand-made' && s.enabled));
  r = await router.request('/installed/skill%3Ahand-made/toggle', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
  assert.deepEqual(await r.json(), { enabled: false });
  j = await (await router.request('/installed')).json();
  assert.ok(j.skills.some((s: any) => s.dir === 'hand-made' && !s.enabled));
  r = await router.request('/skills/hand-made');
  assert.match(((await r.json()) as any).md, /A local skill/);
  r = await router.request('/skills/..%2F..%2Fetc');
  assert.equal(r.status, 400);
  r = await router.request('/mcp', { method: 'POST', body: JSON.stringify({ name: 'x', transport: 'http', url: 'ftp://nope' }), headers: { 'content-type': 'application/json' } });
  assert.equal(r.status, 400);
  r = await router.request('/search?type=bogus');
  assert.equal(r.status, 400);
  r = await router.request('/installed/skill%3Ahand-made', { method: 'DELETE' });
  assert.equal(r.status, 200);
  assert.ok(!fs.existsSync(path.join(paths.skills, 'hand-made')));
});
