import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-backup-'));
const out = path.join(dir, 'out');
process.env.ATLAS_DATA_DIR = path.join(dir, 'data');
process.env.ATLAS_BACKUP_DIR = out;
process.env.ATLAS_AUTH = 'off';

const { config, paths } = await import('../src/server/config.ts');
const { app } = await import('../src/server/index.ts');
const { run, all } = await import('../src/server/db.ts');
const { setSecret } = await import('../src/server/secrets.ts');
const { getSettings, updateSettings, reloadSettings } = await import('../src/server/settings.ts');
const b = await import('../src/server/backup.ts');

const H = { 'content-type': 'application/json', 'x-atlas': '1' };
const patch = (backups: any) => app.request('/api/settings', { method: 'PATCH', headers: H, body: JSON.stringify({ backups }) });
const names = () => b.listBackups().map((f) => f.name);
const at = (day: number, h: number, m = 0) => new Date(2027, 0, day, h, m);
const cli = (dataDir: string, ...args: string[]) =>
  spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', 'src/server/backup-cli.ts', ...args], { env: { ...process.env, ATLAS_DATA_DIR: dataDir }, encoding: 'utf8' });

before(() => {
  setSecret('tavily', 'a-made-up-value');
  run("INSERT INTO documents (id, type, title, content, created_at, updated_at) VALUES ('d1', 'doc', 'My memo', '{}', 1, 1)");
  fs.mkdirSync(path.join(paths.workspaces, 'app1'));
  fs.writeFileSync(path.join(paths.workspaces, 'app1', 'index.html'), 'hello');
  fs.mkdirSync(path.join(config.dataDir, 'plugins', 'p'), { recursive: true });
  fs.writeFileSync(path.join(config.dataDir, 'plugins', 'p', 'x.txt'), 'plugin');
});
beforeEach(() => {
  fs.rmSync(out, { recursive: true, force: true });
  run('DELETE FROM settings');
  reloadSettings();
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('nightly backups are on by default and nothing is ever deleted by default', () => {
  assert.deepEqual(getSettings().backups, { auto: true, keep: 0 });
});

test('a backup holds everything, is private, and leaves no temporary files', async () => {
  const f = await b.runBackup();
  const file = path.join(out, f.name);
  const list = execFileSync('tar', ['-tzf', file], { encoding: 'utf8' });
  for (const n of ['atlas.db', 'master.key', 'workspaces/app1/index.html', 'plugins/p/x.txt']) assert.match(list, new RegExp(`^${n}$`, 'm'));
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(out).mode & 0o777, 0o700);
  assert.deepEqual(fs.readdirSync(out), [f.name]);
});

test('works on a small cloud disk, but never fills it', async (t) => {
  const GB = 1024 ** 3;
  const disk = { size: 0, free: 0 };
  t.mock.method(fs, 'statfsSync', () => ({ bsize: 4096, blocks: disk.size / 4096, bavail: disk.free / 4096 }) as any);
  const backUp = (size: number, free: number) => (Object.assign(disk, { size, free }), b.runBackup());
  assert.ok(await backUp(1 * GB, 0.88 * GB), '1 GB disk');
  assert.ok(await backUp(0.5 * GB, 0.4 * GB), '500 MB disk');
  await assert.rejects(backUp(1 * GB, 0.05 * GB), /nearly full/);
  const big = path.join(paths.workspaces, 'app1', 'video.mp4');
  fs.writeFileSync(big, '');
  fs.truncateSync(big, 0.5 * GB);
  await assert.rejects(backUp(1 * GB, 0.4 * GB), /nearly full/, 'project files count too');
  fs.rmSync(big);
  assert.ok(await backUp(1 * GB, 0.4 * GB));
  await assert.rejects(backUp(500 * GB, 1.9 * GB), /nearly full/, 'a big disk still keeps 2 GB free');
  assert.ok(await backUp(500 * GB, 3 * GB));
});

test('runs once a night, and catches up once after the machine was off', async () => {
  assert.equal(await b.backupTick(at(1, 12)), true, 'first ever');
  assert.equal(await b.backupTick(at(1, 13)), false);
  assert.equal(await b.backupTick(at(2, 2, 59)), false);
  assert.equal(await b.backupTick(at(2, 3, 1)), true);
  assert.equal(await b.backupTick(at(2, 3, 2)), false);
  assert.equal(await b.backupTick(at(9, 18)), true, 'off for a week');
  assert.equal(await b.backupTick(at(9, 19)), false);
  assert.equal(names().length, 3);
});

test('switched off, it does nothing by itself', async () => {
  assert.equal((await patch({ auto: false })).status, 200);
  assert.equal(await b.backupTick(at(1, 12)), false);
  assert.deepEqual(names(), []);
});

test('older backups go only after a limit is chosen, and other files are left alone', async () => {
  for (let d = 1; d <= 9; d++) await b.runBackup(at(d, 3));
  assert.equal(names().length, 9);
  fs.writeFileSync(path.join(out, 'my-notes.txt'), 'mine');
  updateSettings({ backups: { auto: true, keep: 7 } });
  await b.runBackup(at(10, 3));
  assert.equal(names().length, 7);
  assert.equal(names()[0], 'atlas-20270110-030000.tar.gz');
  assert.equal(names()[6], 'atlas-20270104-030000.tar.gz');
  assert.ok(fs.existsSync(path.join(out, 'my-notes.txt')));
});

test('a failure is reported, keeps old backups, and is retried an hour later', async () => {
  updateSettings({ backups: { auto: true, keep: 7 } });
  await b.runBackup(at(1, 3));
  const PATH = process.env.PATH;
  process.env.PATH = '';
  try {
    await assert.rejects(b.backupTick(at(5, 4)));
  } finally {
    process.env.PATH = PATH;
  }
  assert.equal(names().length, 1);
  assert.equal(fs.readdirSync(out).length, 1, 'no leftovers');
  assert.equal(b.backupStatus(at(5, 5)).problem, true);
  assert.ok(b.backupStatus(at(5, 5)).error);
  assert.equal(await b.backupTick(at(5, 4, 30)), false);
  assert.equal(await b.backupTick(at(5, 5, 1)), true);
  assert.equal(b.backupStatus(at(5, 5, 2)).error, null);
  assert.equal(b.backupStatus(at(5, 5, 2)).problem, false);
});

test('bad settings are refused', async () => {
  for (const bad of [{ keep: 1 }, { keep: -1 }, { keep: 'x' }, { auto: 'yes' }, { dir: '/' }, null]) assert.equal((await patch(bad)).status, 400);
  assert.deepEqual(getSettings().backups, { auto: true, keep: 0 });
});

test('the Back up now button works, and two at once make one backup', async () => {
  const post = () => app.request('/api/backups', { method: 'POST', headers: H });
  const [x, y] = await Promise.all([post(), post()]);
  assert.equal(x.status, 200);
  assert.equal(y.status, 200);
  assert.equal(((await x.json()) as any).count, 1);
});

test('restore brings everything back, keys included, and keeps what it replaced', async () => {
  const f = await b.runBackup();
  const target = path.join(dir, 'other-mac');
  fs.mkdirSync(path.join(target, 'workspaces', 'newer'), { recursive: true });
  fs.writeFileSync(path.join(target, 'master.key'), 'old-key');
  const r = cli(target, 'restore', path.join(out, f.name));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(target, 'workspaces', 'app1', 'index.html'), 'utf8'), 'hello');
  assert.equal(fs.readFileSync(path.join(target, 'plugins', 'p', 'x.txt'), 'utf8'), 'plugin');
  const kept = fs.readdirSync(target).find((n) => n.startsWith('before-restore-'))!;
  assert.equal(fs.readFileSync(path.join(target, kept, 'master.key'), 'utf8'), 'old-key');
  assert.ok(fs.existsSync(path.join(target, kept, 'workspaces', 'newer')));
  const read = "const s=await import('./src/server/secrets.ts');const d=await import('./src/server/db.ts');console.log(s.getSecret('tavily')+'|'+d.get('SELECT title FROM documents').title)";
  const got = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', 'tsx', '--input-type=module', '-e', read], { env: { ...process.env, ATLAS_DATA_DIR: target, TAVILY_API_KEY: '' }, encoding: 'utf8' });
  assert.equal(got.stdout.trim(), 'a-made-up-value|My memo', got.stderr);
  assert.equal(all('SELECT id FROM documents').length, 1, 'the running copy was not touched');
});

test('a damaged or unrelated file changes nothing', () => {
  const target = path.join(dir, 'untouched');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'master.key'), 'keep-me');
  const bad = path.join(dir, 'bad.tar.gz');
  fs.writeFileSync(bad, 'not a backup');
  const other = path.join(dir, 'other.tar.gz');
  execFileSync('tar', ['-czf', other, '-C', dir, 'bad.tar.gz']);
  for (const f of [bad, other]) assert.equal(cli(target, 'restore', f).status, 1);
  assert.equal(fs.readFileSync(path.join(target, 'master.key'), 'utf8'), 'keep-me');
  assert.deepEqual(fs.readdirSync(target).filter((n) => /restore/.test(n)), []);
});
