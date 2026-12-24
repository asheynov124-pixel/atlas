import fs from 'node:fs';
import path from 'node:path';

/**
 * Some cloud machines sleep about a minute after the last page is closed, even with a job half
 * done. Ample's stays up while a file in this folder names a time in the future (Unix seconds).
 * Anywhere else the folder doesn't exist, and nothing happens.
 */
const HOLD_SECONDS = 180;
const working = new Set<string>();
let timer: NodeJS.Timeout | undefined;

function hold() {
  const dir = process.env.AMPLE_AWAKE_DIR || '/run/ample/awake';
  if (!fs.existsSync(dir)) return;
  const file = path.join(dir, 'atlas-studio');
  try {
    if (working.size) fs.writeFileSync(file, String(Math.floor(Date.now() / 1000) + HOLD_SECONDS));
    else fs.rmSync(file, { force: true });
  } catch (e) {
    console.error(`[awake] this machine may sleep during a job: ${(e as Error).message}`);
  }
}

/** Keeps the machine up until `letSleep` is called with the same id. It lapses by itself if Atlas stops. */
export function stayAwake(id: string) {
  working.add(id);
  if (timer) return;
  hold();
  timer = setInterval(hold, 60_000);
  timer.unref();
}

export function letSleep(id: string) {
  if (!working.delete(id) || working.size) return;
  clearInterval(timer);
  timer = undefined;
  hold();
}
