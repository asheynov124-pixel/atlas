import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-awake-'));
process.env.ATLAS_DATA_DIR = path.join(dir, 'data');
process.env.AMPLE_AWAKE_DIR = path.join(dir, 'awake');
const file = path.join(dir, 'awake', 'atlas-studio');
fs.mkdirSync(path.join(dir, 'awake'));

const { ensureDirs } = await import('../src/server/config.ts');
ensureDirs();
const { db } = await import('../src/server/db.ts');
db();
const { startRun } = await import('../src/server/hub.ts');
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const heldFor = () => Number(fs.readFileSync(file, 'utf8')) - Date.now() / 1000;

test('a cloud machine is kept up while any job runs, and let go when the last one ends', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() });
  const one = startRun('factory');
  const two = startRun('research');
  assert.ok(heldFor() > 170);
  t.mock.timers.tick(10 * 60_000);
  assert.ok(heldFor() > 110, 'still held ten minutes in');
  one.finish();
  assert.ok(fs.existsSync(file), 'the other job is still going');
  two.fail(new Error('no'));
  assert.ok(!fs.existsSync(file));
  t.mock.timers.tick(10 * 60_000);
  assert.ok(!fs.existsSync(file), 'nothing holds it while idle');
});

test('on a machine without that folder nothing is written', () => {
  process.env.AMPLE_AWAKE_DIR = path.join(dir, 'missing');
  startRun('factory').finish();
  assert.ok(!fs.existsSync(path.join(dir, 'missing')));
});
