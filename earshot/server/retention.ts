// Automatic audio deletion. Audio is the bulk of the database (about 22 MB an
// hour); transcripts and documents are tiny. With a rule set in Settings, the
// audio of finished recordings older than the rule is deleted and the text is
// kept. Recordings marked "Keep audio" (a litigation hold, say) are never
// touched, and neither is anything still recording, processing or failed,
// since those may still need their audio.
import type { RetentionReport } from '../shared/types.js';
import { getSetting, now, putSetting, q } from './db.js';
import { deleteAudio } from './media.js';
import { getSettings } from './settings.js';

const DAY_MS = 24 * 3600_000;
/** Run the rule at most this often on its own; changing the rule runs it at once. */
const EVERY_MS = 6 * 3600_000;
/** Cap per run so one request never spends long on it; the rest go next run. */
const PER_RUN = 100;

const cutoff = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();

/** The notes a rule of `days` covers: finished, not held, still holding audio, older than the cutoff. */
const DUE = `audio_bytes > 0 AND audio_hold = 0 AND status = 'ready' AND created_at < ?`;

export async function retentionReport(days: number): Promise<RetentionReport> {
  const sum = async (where: string, ...args: unknown[]) => {
    const r = await q.get(`SELECT COUNT(*) AS n, COALESCE(SUM(audio_bytes), 0) AS b FROM es_notes WHERE ${where}`, ...args);
    return { count: Number(r?.n ?? 0), bytes: Number(r?.b ?? 0) };
  };
  return {
    days,
    total: await sum('audio_bytes > 0'),
    held: await sum('audio_bytes > 0 AND audio_hold = 1'),
    wouldDelete: days > 0 ? await sum(DUE, cutoff(days)) : { count: 0, bytes: 0 },
  };
}

/**
 * Apply the saved rule. Without `force` it runs at most every six hours, so it
 * can ride along on ordinary requests: no scheduler is needed, because audio
 * only piles up while the app is in use.
 */
export async function applyRetention(force = false): Promise<{ count: number; bytes: number }> {
  const { audioRetentionDays: days } = await getSettings();
  if (!days) return { count: 0, bytes: 0 };
  if (!force) {
    const last = (await getSetting<number>('retention:lastRun')) ?? 0;
    if (Date.now() - last < EVERY_MS) return { count: 0, bytes: 0 };
  }
  await putSetting('retention:lastRun', Date.now());
  const rows = await q.all(`SELECT id, audio_bytes FROM es_notes WHERE ${DUE} ORDER BY created_at LIMIT ?`, cutoff(days), PER_RUN);
  let bytes = 0;
  for (const row of rows) {
    await deleteAudio(row.id);
    await q.run('UPDATE es_notes SET audio_bytes = 0, audio_removed_at = ? WHERE id = ?', now(), row.id);
    bytes += Number(row.audio_bytes ?? 0);
  }
  // More than one run's worth: let the next request carry on rather than wait six hours.
  if (rows.length === PER_RUN) await putSetting('retention:lastRun', 0);
  return { count: rows.length, bytes };
}
