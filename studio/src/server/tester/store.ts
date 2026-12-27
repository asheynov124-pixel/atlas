import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../config.js';
import { all, get, run } from '../db.js';
import { HttpError } from '../util.js';
import { LIMITS, type AppTest } from './types.js';

/** What a test remembers for itself: which files it tested. */
export interface SavedTest extends Omit<AppTest, 'outOfDate'> {
  print: string;
}

export const shotsDir = (testId: string) => path.join(paths.tests, testId);

export function saveTest(t: SavedTest) {
  // Only ever an update after the first time, so a test whose app was deleted stays deleted.
  run('UPDATE app_tests SET data = ? WHERE id = ?', JSON.stringify(t), t.id);
}

export function addTest(t: SavedTest) {
  run('INSERT INTO app_tests (id, project_id, data, created_at) VALUES (?, ?, ?, ?)', t.id, t.projectId, JSON.stringify(t), t.createdAt);
  const old = testsOf(t.projectId).slice(LIMITS.keep);
  for (const o of old) if (o.status !== 'working') drop(o.id);
}

export const testsOf = (projectId: string): SavedTest[] => all<{ data: string }>('SELECT data FROM app_tests WHERE project_id = ? ORDER BY created_at DESC, rowid DESC', projectId).map((r) => JSON.parse(r.data));

export function getTest(id: string): SavedTest {
  const row = get<{ data: string }>('SELECT data FROM app_tests WHERE id = ?', id);
  if (!row) throw new HttpError(404, 'That test isn’t here any more.');
  return JSON.parse(row.data);
}

function drop(id: string) {
  run('DELETE FROM app_tests WHERE id = ?', id);
  fs.rmSync(shotsDir(id), { recursive: true, force: true });
}

export function deleteTests(projectId: string) {
  for (const t of testsOf(projectId)) drop(t.id);
}

/** A restart ends any test that was under way. It is quick to run again, so it isn't carried on. */
export function endCutOffTests() {
  for (const { data } of all<{ data: string }>("SELECT data FROM app_tests WHERE json_extract(data, '$.status') = 'working'"))
    saveTest({ ...JSON.parse(data), status: 'failed', message: 'Atlas restarted during this test. Run it again.', endedAt: Date.now() });
}
