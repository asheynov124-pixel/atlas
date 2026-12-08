// Audio storage and conversion.
//
// Why the database and not /tmp: on Vercel every request can land on a
// different machine, so a file written to /tmp by one upload request is not
// there for the next. Earshot 1 kept recording chunks in /tmp, and the request
// that finished a recording often found only the later chunks, without the
// WebM header, which is the "EBML header parsing failed" error. Here every
// uploaded part goes into the database, and whichever machine finishes the
// recording reads all of them back.
//
// Why MP3: speech services each accept a different set of formats, and several
// reject WebM and MP4 from phones. Every recording is converted once to small
// mono MP3, which all of them accept and every browser can play.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, open as openFile, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { q } from './db.js';
import { HttpError } from './http.js';

export const PLAY_CHUNK = 1024 * 1024;
export const MAX_PART = 4 * 1024 * 1024;

let ffmpegBin: string | null | undefined;
export async function ffmpeg(): Promise<string | null> {
  if (ffmpegBin !== undefined) return ffmpegBin;
  const candidates = [process.env.FFMPEG_PATH];
  try {
    const mod = (await import('ffmpeg-static')) as unknown as { default: string | null };
    candidates.push(mod.default ?? undefined);
  } catch {
    /* not installed */
  }
  candidates.push('/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg');
  ffmpegBin = candidates.find((c): c is string => Boolean(c && existsSync(c))) ?? null;
  return ffmpegBin;
}

function run(bin: string, args: string[], timeoutMs = 240_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d: Buffer) => {
      err += d.toString();
      if (err.length > 200_000) err = err.slice(-100_000);
    });
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(err);
      else reject(new Error(friendlyFfmpeg(err)));
    });
  });
}

function friendlyFfmpeg(log: string): string {
  if (/EBML header parsing failed|Invalid data found|moov atom not found/i.test(log)) {
    return 'The audio file is damaged or incomplete, so it could not be read.';
  }
  if (/does not contain any stream|matches no streams|Output file is empty|no audio/i.test(log)) {
    return 'That file has no audio track.';
  }
  const last = log.trim().split('\n').slice(-2).join(' ').slice(0, 300);
  return `The audio could not be converted (${last}).`;
}

export async function workDir(noteId: string): Promise<string> {
  const dir = join(tmpdir(), 'earshot2', `${noteId}-${Date.now().toString(36)}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

export const cleanup = (dir: string) => rm(dir, { recursive: true, force: true }).catch(() => undefined);

// ---- uploaded parts --------------------------------------------------------

export async function putPart(noteId: string, seq: number, data: Uint8Array) {
  if (data.byteLength === 0) throw new HttpError(400, 'That part was empty.');
  if (data.byteLength > MAX_PART) throw new HttpError(413, 'That part is too large.');
  await q.run(
    `INSERT INTO es_blobs (note_id, kind, seq, data) VALUES (?, 'src', ?, ?)
     ON CONFLICT(note_id, kind, seq) DO UPDATE SET data = excluded.data`,
    noteId,
    seq,
    data,
  );
}

export async function partSeqs(noteId: string): Promise<number[]> {
  const rows = await q.all(`SELECT seq FROM es_blobs WHERE note_id = ? AND kind = 'src' ORDER BY seq`, noteId);
  return rows.map((r) => Number(r.seq));
}

/** Streams blob rows of one kind, in order, into a file, a few MB per query. */
async function blobsToFile(noteId: string, kind: 'src' | 'play', path: string, upTo?: number): Promise<number> {
  const sizes = await q.all(
    `SELECT seq, length(data) AS n FROM es_blobs WHERE note_id = ? AND kind = ? ${upTo !== undefined ? 'AND seq < ?' : ''} ORDER BY seq`,
    noteId,
    kind,
    ...(upTo !== undefined ? [upTo] : []),
  );
  const fh = await openFile(path, 'w');
  let total = 0;
  try {
    let batch: number[] = [];
    let bytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      const rows = await q.all(
        `SELECT seq, data FROM es_blobs WHERE note_id = ? AND kind = ? AND seq >= ? AND seq <= ? ORDER BY seq`,
        noteId,
        kind,
        batch[0],
        batch[batch.length - 1],
      );
      for (const r of rows) {
        const buf = toBuffer(r.data);
        await fh.write(buf);
        total += buf.byteLength;
      }
      batch = [];
      bytes = 0;
    };
    for (const s of sizes) {
      const n = Number(s.n);
      if (bytes + n > 6 * 1024 * 1024) await flush();
      batch.push(Number(s.seq));
      bytes += n;
    }
    await flush();
  } finally {
    await fh.close();
  }
  return total;
}

function toBuffer(v: unknown): Buffer {
  if (v instanceof ArrayBuffer) return Buffer.from(v);
  if (ArrayBuffer.isView(v)) return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  if (typeof v === 'string') return Buffer.from(v, 'base64');
  throw new Error('Unexpected blob value from the database.');
}

/**
 * Joins the uploaded parts and converts them to the playback MP3, which is
 * stored in 1 MB rows. Returns the duration and size. Removes the parts.
 */
export async function prepareAudio(noteId: string, partCount: number): Promise<{ durationSec: number; bytes: number }> {
  const bin = await ffmpeg();
  if (!bin) throw new Error('The audio converter (ffmpeg) is missing from this deployment.');
  const dir = await workDir(noteId);
  try {
    const src = join(dir, 'source.bin');
    const got = await blobsToFile(noteId, 'src', src, partCount || undefined);
    if (got === 0) throw new Error('No audio was uploaded for this recording.');
    const out = join(dir, 'audio.mp3');
    const log = await run(bin, [
      '-hide_banner',
      '-nostdin',
      '-y',
      '-err_detect',
      'ignore_err',
      '-i',
      src,
      '-vn',
      '-map',
      '0:a:0',
      '-ac',
      '1',
      '-ar',
      '24000',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '48k',
      out,
    ]);
    const durationSec = lastTime(log);
    const mp3 = await readFile(out);
    if (mp3.byteLength < 1000 || durationSec < 0.3) throw new Error('The recording is empty. Check that the microphone was allowed and working.');
    await q.run(`DELETE FROM es_blobs WHERE note_id = ? AND kind = 'play'`, noteId);
    for (let i = 0, seq = 0; i < mp3.byteLength; i += PLAY_CHUNK, seq++) {
      await q.run(`INSERT INTO es_blobs (note_id, kind, seq, data) VALUES (?, 'play', ?, ?)`, noteId, seq, mp3.subarray(i, i + PLAY_CHUNK));
    }
    await q.run(`DELETE FROM es_blobs WHERE note_id = ? AND kind = 'src'`, noteId);
    return { durationSec, bytes: mp3.byteLength };
  } finally {
    await cleanup(dir);
  }
}

/** The last "time=hh:mm:ss.xx" ffmpeg printed, in seconds. */
function lastTime(log: string): number {
  const all = [...log.matchAll(/time=(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g)];
  const m = all.at(-1);
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  const d = /Duration: (\d+):(\d{2}):(\d{2}(?:\.\d+)?)/.exec(log);
  return d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0;
}

/** Writes the playback MP3 to a work folder for transcription. */
export async function playbackFile(noteId: string, dir: string): Promise<string> {
  const path = join(dir, 'audio.mp3');
  const n = await blobsToFile(noteId, 'play', path);
  if (!n) throw new Error('This note has no audio.');
  return path;
}

export interface Piece {
  path: string;
  offset: number;
}

/** Cuts an MP3 into pieces of at most `seconds`, without re-encoding. */
export async function splitAudio(path: string, seconds: number, durationSec: number): Promise<Piece[]> {
  if (durationSec <= seconds + 30) return [{ path, offset: 0 }];
  const bin = await ffmpeg();
  if (!bin) throw new Error('The audio converter (ffmpeg) is missing from this deployment.');
  const dir = join(path, '..', 'pieces');
  await mkdir(dir, { recursive: true });
  await run(bin, ['-hide_banner', '-nostdin', '-y', '-i', path, '-f', 'segment', '-segment_time', String(seconds), '-reset_timestamps', '1', '-c', 'copy', join(dir, 'p%03d.mp3')]);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.mp3')).sort();
  return files.map((f, i) => ({ path: join(dir, f), offset: i * seconds }));
}

/** A short silent MP3, for checking that a transcription key works. */
export async function silentSample(): Promise<Buffer> {
  const bin = await ffmpeg();
  if (!bin) throw new Error('The audio converter (ffmpeg) is missing from this deployment.');
  const dir = await workDir('sample');
  try {
    const out = join(dir, 'silence.mp3');
    await run(bin, ['-hide_banner', '-nostdin', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '1.5', '-c:a', 'libmp3lame', '-b:a', '32k', out]);
    return await readFile(out);
  } finally {
    await cleanup(dir);
  }
}

// ---- playback --------------------------------------------------------------

const RANGE_WINDOW = 2 * PLAY_CHUNK;

/** Serves the playback MP3 with HTTP range support. */
export async function audioResponse(req: Request, noteId: string, total: number, download?: string): Promise<Response> {
  if (!total) throw new HttpError(404, 'This note has no audio.');
  const base: Record<string, string> = {
    'content-type': 'audio/mpeg',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=3600',
  };
  if (download) base['content-disposition'] = `attachment; filename="${download.replace(/"/g, '')}"`;
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') ?? '');
  if (!range) {
    if (req.method === 'HEAD') return new Response(null, { headers: { ...base, 'content-length': String(total) } });
    return new Response(streamRange(noteId, 0, total - 1), { headers: { ...base, 'content-length': String(total) } });
  }
  let start: number;
  let end: number;
  if (range[1] === '' && range[2] !== '') {
    start = Math.max(0, total - Number(range[2]));
    end = total - 1;
  } else {
    start = Number(range[1] || 0);
    end = range[2] === '' ? total - 1 : Math.min(Number(range[2]), total - 1);
  }
  if (start >= total || start > end) {
    return new Response(null, { status: 416, headers: { ...base, 'content-range': `bytes */${total}` } });
  }
  end = Math.min(end, start + RANGE_WINDOW - 1);
  const body = req.method === 'HEAD' ? null : await readRange(noteId, start, end);
  return new Response(body, {
    status: 206,
    headers: { ...base, 'content-range': `bytes ${start}-${end}/${total}`, 'content-length': String(end - start + 1) },
  });
}

async function readRange(noteId: string, start: number, end: number): Promise<Uint8Array<ArrayBuffer>> {
  const first = Math.floor(start / PLAY_CHUNK);
  const last = Math.floor(end / PLAY_CHUNK);
  const rows = await q.all(
    `SELECT seq, data FROM es_blobs WHERE note_id = ? AND kind = 'play' AND seq >= ? AND seq <= ? ORDER BY seq`,
    noteId,
    first,
    last,
  );
  const joined = Buffer.concat(rows.map((r) => toBuffer(r.data)));
  const from = start - first * PLAY_CHUNK;
  return new Uint8Array(joined.subarray(from, from + (end - start + 1)));
}

function streamRange(noteId: string, start: number, end: number): ReadableStream<Uint8Array> {
  let pos = start;
  return new ReadableStream({
    async pull(ctrl) {
      if (pos > end) return ctrl.close();
      const stop = Math.min(end, pos + RANGE_WINDOW - 1);
      ctrl.enqueue(await readRange(noteId, pos, stop));
      pos = stop + 1;
    },
  });
}

export async function deleteAudio(noteId: string) {
  await q.run('DELETE FROM es_blobs WHERE note_id = ?', noteId);
}

export async function fileSize(path: string) {
  return (await stat(path)).size;
}

export { readFile, writeFile };
