// Recording. One recorder for the whole app, so the recording keeps going
// while you move between screens. Audio is cut into parts every few seconds,
// saved on the device first, then uploaded in the background.
import { api, ApiError } from './api';
import { local, type LocalRec } from './local';

export type RecState = 'idle' | 'starting' | 'recording' | 'paused' | 'finishing' | 'error';

const MIME_CHOICES = ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
const PART_MS = 5000;
const PART_BYTES = 512 * 1024;

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  return MIME_CHOICES.find((m) => MediaRecorder.isTypeSupported?.(m)) ?? '';
}

export function micError(err: unknown): string {
  const name = (err as Error)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Earshot needs the microphone. Allow microphone access for this site in your browser settings, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found on this device.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The microphone is being used by another app or call. Close it and try again.';
  if (typeof MediaRecorder === 'undefined') return 'This browser cannot record audio. Use Safari, Chrome, Edge or Firefox.';
  return (err as Error)?.message || 'Recording could not start.';
}

export interface RecMeta {
  title?: string;
  context?: string;
  template?: string;
}

class Recorder {
  state: RecState = 'idle';
  error = '';
  rec: LocalRec | null = null;
  uploading = false;
  offline = false;
  level = 0;
  private mr: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private chunks: Blob[] = [];
  private chunkBytes = 0;
  private lastFlush = 0;
  private acc = 0;
  private since = 0;
  private wake: { release(): Promise<void> } | null = null;
  private listeners = new Set<() => void>();
  private pumping: Promise<void> | null = null;
  private levelTimer = 0;

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private emit() {
    this.listeners.forEach((f) => f());
  }

  get elapsed(): number {
    return (this.acc + (this.state === 'recording' ? performance.now() - this.since : 0)) / 1000;
  }
  get active() {
    return this.state === 'recording' || this.state === 'paused' || this.state === 'starting' || this.state === 'finishing';
  }
  get uploadedCount() {
    return this.rec?.uploaded.length ?? 0;
  }

  async start(meta: RecMeta = {}) {
    if (this.active) return;
    this.state = 'starting';
    this.error = '';
    this.emit();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      this.state = 'error';
      this.error = micError(err);
      this.emit();
      return;
    }
    const mime = pickMime();
    try {
      this.mr = new MediaRecorder(this.stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 48000 });
    } catch (err) {
      this.cleanupStream();
      this.state = 'error';
      this.error = micError(err);
      this.emit();
      return;
    }
    this.rec = {
      recId: crypto.randomUUID(),
      noteId: null,
      mime: this.mr.mimeType || mime || 'audio/webm',
      startedAt: new Date().toISOString(),
      parts: 0,
      uploaded: [],
      durationSec: 0,
      bookmarks: [],
      state: 'recording',
      ...meta,
    };
    await local.putRec(this.rec).catch(() => undefined);
    this.chunks = [];
    this.chunkBytes = 0;
    this.lastFlush = performance.now();
    this.mr.ondataavailable = (e) => {
      if (!e.data?.size) return;
      this.chunks.push(e.data);
      this.chunkBytes += e.data.size;
      if (performance.now() - this.lastFlush >= PART_MS || this.chunkBytes >= PART_BYTES) void this.flush();
    };
    this.stream.getAudioTracks()[0]?.addEventListener('ended', () => {
      if (this.state === 'recording' || this.state === 'paused') void this.stop();
    });
    this.mr.start(1000);
    this.acc = 0;
    this.since = performance.now();
    this.state = 'recording';
    this.meter();
    void this.keepAwake();
    document.addEventListener('visibilitychange', this.onVisible);
    this.emit();
    void this.ensureNote();
  }

  private onVisible = () => {
    if (document.visibilityState === 'visible' && this.active) void this.keepAwake();
  };

  private async keepAwake() {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
      if (nav.wakeLock && !this.wake) {
        this.wake = await nav.wakeLock.request('screen');
        (this.wake as unknown as EventTarget).addEventListener?.('release', () => (this.wake = null));
      }
    } catch {
      /* not supported or not allowed */
    }
  }

  private meter() {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx();
      void this.ctx.resume();
      const src = this.ctx.createMediaStreamSource(this.stream!);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      src.connect(this.analyser);
      const buf = new Float32Array(this.analyser.fftSize);
      const tick = () => {
        if (!this.analyser) return;
        this.analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const rms = Math.sqrt(sum / buf.length);
        this.level = this.state === 'recording' ? Math.min(1, Math.pow(rms * 6, 0.7)) : 0;
      };
      this.levelTimer = window.setInterval(tick, 70);
    } catch {
      /* metering is optional */
    }
  }

  pause() {
    if (this.state !== 'recording' || !this.mr) return;
    this.mr.pause();
    this.acc += performance.now() - this.since;
    this.state = 'paused';
    this.emit();
  }

  resume() {
    if (this.state !== 'paused' || !this.mr) return;
    this.mr.resume();
    this.since = performance.now();
    this.state = 'recording';
    this.emit();
  }

  mark(label?: string) {
    if (!this.rec) return;
    this.rec.bookmarks.push({ at: Math.round(this.elapsed), label });
    void local.putRec(this.rec);
    this.emit();
  }

  setMeta(meta: RecMeta) {
    if (!this.rec) return;
    Object.assign(this.rec, meta);
    void local.putRec(this.rec);
  }

  private flushChain: Promise<void> = Promise.resolve();

  /** Saves the buffered audio as the next part. Calls run one after another. */
  private flush(): Promise<void> {
    this.flushChain = this.flushChain.then(() => this.doFlush()).catch(() => undefined);
    return this.flushChain;
  }

  private async doFlush() {
    if (!this.rec || !this.chunks.length) return;
    const blob = new Blob(this.chunks, { type: this.rec.mime });
    this.chunks = [];
    this.chunkBytes = 0;
    this.lastFlush = performance.now();
    const seq = this.rec.parts++;
    this.rec.durationSec = Math.round(this.elapsed);
    await local.putPart(this.rec.recId, seq, blob).catch(() => undefined);
    await local.putRec(this.rec).catch(() => undefined);
    void this.pump();
    this.emit();
  }

  private async ensureNote(): Promise<string | null> {
    if (!this.rec) return null;
    if (this.rec.noteId) return this.rec.noteId;
    try {
      const n = await api<{ id: string }>('/api/notes', {
        body: { kind: 'recording', mime: this.rec.mime, title: this.rec.title ?? '', context: this.rec.context ?? '', ...(this.rec.template !== undefined ? { template: this.rec.template } : {}) },
      });
      this.rec.noteId = n.id;
      await local.putRec(this.rec);
      this.offline = false;
      void this.pump();
      return n.id;
    } catch {
      this.offline = true;
      this.emit();
      return null;
    }
  }

  /** Uploads saved parts in order, retrying with backoff. */
  private pump(): Promise<void> {
    if (this.pumping) return this.pumping;
    this.pumping = (async () => {
      let wait = 1000;
      this.uploading = true;
      this.emit();
      while (this.rec) {
        const rec = this.rec;
        const noteId = rec.noteId ?? (await this.ensureNote());
        const next = Array.from({ length: rec.parts }, (_, i) => i).find((i) => !rec.uploaded.includes(i));
        if (next === undefined) break;
        if (!noteId) {
          await sleep(wait);
          wait = Math.min(wait * 2, 15000);
          continue;
        }
        try {
          const blob = await local.getPart(rec.recId, next);
          if (blob) await api(`/api/notes/${noteId}/parts/${next}`, { method: 'PUT', raw: blob });
          rec.uploaded.push(next);
          await local.putRec(rec);
          this.offline = false;
          wait = 1000;
          this.emit();
        } catch {
          this.offline = true;
          this.emit();
          await sleep(wait);
          wait = Math.min(wait * 2, 15000);
        }
      }
      this.uploading = false;
      this.pumping = null;
      this.emit();
    })();
    return this.pumping;
  }

  /** Stops, uploads the rest, and asks the server to process. Returns the note id. */
  async stop(): Promise<string | null> {
    if (!this.mr || !this.rec || (this.state !== 'recording' && this.state !== 'paused')) return null;
    const duration = this.elapsed;
    this.state = 'finishing';
    this.emit();
    await new Promise<void>((resolve) => {
      this.mr!.onstop = () => resolve();
      try {
        this.mr!.stop();
      } catch {
        resolve();
      }
    });
    this.acc = duration * 1000;
    await this.flush();
    this.rec.durationSec = Math.round(duration);
    this.rec.state = 'stopped';
    await local.putRec(this.rec).catch(() => undefined);
    this.cleanupStream();
    const rec = this.rec;
    try {
      const id = await finishLocal(rec, () => this.emit());
      this.reset();
      return id;
    } catch (err) {
      // Let go of it: the home screen offers to upload it again from this device.
      this.rec = null;
      this.mr = null;
      this.state = 'error';
      this.error = err instanceof ApiError && err.status === 0 ? 'No connection. The recording is saved on this device and will upload when you are back online.' : (err as Error).message;
      this.emit();
      return null;
    }
  }

  /** Throws away the current recording. */
  async discard() {
    try {
      this.mr?.stop();
    } catch {
      /* already stopped */
    }
    const rec = this.rec;
    this.cleanupStream();
    if (rec) {
      await local.drop(rec.recId).catch(() => undefined);
      if (rec.noteId) await api(`/api/notes/${rec.noteId}?forever=1`, { method: 'DELETE' }).catch(() => undefined);
    }
    this.reset();
  }

  private cleanupStream() {
    window.clearInterval(this.levelTimer);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.analyser = null;
    void this.wake?.release().catch(() => undefined);
    this.wake = null;
    document.removeEventListener('visibilitychange', this.onVisible);
  }

  reset() {
    this.state = 'idle';
    this.error = '';
    this.rec = null;
    this.mr = null;
    this.acc = 0;
    this.level = 0;
    this.emit();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Uploads every saved part of a stopped recording and asks the server to
 * process it. Used when a recording stops, and to rescue one that was cut
 * off (closed tab, dead battery).
 */
export async function finishLocal(rec: LocalRec, onProgress?: (done: number, total: number) => void): Promise<string> {
  if (!rec.noteId) {
    const n = await api<{ id: string }>('/api/notes', {
      body: { kind: 'recording', mime: rec.mime, title: rec.title ?? '', context: rec.context ?? '', ...(rec.template !== undefined ? { template: rec.template } : {}) },
    });
    rec.noteId = n.id;
    await local.putRec(rec);
  }
  const noteId = rec.noteId;
  if (rec.title || rec.context || rec.template !== undefined) {
    await api(`/api/notes/${noteId}`, { method: 'PATCH', body: { title: rec.title ?? '', context: rec.context ?? '', ...(rec.template !== undefined ? { template: rec.template } : {}) } }).catch(() => undefined);
  }
  const { seqs } = await api<{ seqs: number[] }>(`/api/notes/${noteId}/parts`);
  const have = new Set(seqs);
  const missing = Array.from({ length: rec.parts }, (_, i) => i).filter((i) => !have.has(i));
  let done = rec.parts - missing.length;
  onProgress?.(done, rec.parts);
  for (const seq of missing) {
    const blob = await local.getPart(rec.recId, seq);
    if (!blob) continue;
    await withRetry(() => api(`/api/notes/${noteId}/parts/${seq}`, { method: 'PUT', raw: blob }));
    onProgress?.(++done, rec.parts);
  }
  const body = { parts: rec.parts, durationSec: rec.durationSec, bookmarks: rec.bookmarks };
  try {
    await withRetry(() => api(`/api/notes/${noteId}/finish`, { body }));
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && Array.isArray(err.data?.missing)) {
      // Some parts never reached this device's storage (the tab was killed): process what exists.
      await api(`/api/notes/${noteId}/finish`, { body: { ...body, force: true } });
    } else throw err;
  }
  await local.drop(rec.recId).catch(() => undefined);
  return noteId;
}

async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let wait = 800;
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      if (i >= tries - 1 || (status >= 400 && status < 500 && status !== 408 && status !== 429)) throw err;
      await sleep(wait);
      wait *= 2;
    }
  }
}

export const recorder = new Recorder();

/** Recordings on this device that never finished uploading. */
export async function unfinished(): Promise<LocalRec[]> {
  try {
    const all = await local.allRecs();
    return all.filter((r) => r.parts > 0 && !(recorder.rec && recorder.rec.recId === r.recId));
  } catch {
    return [];
  }
}

/** Uploads a file in 2 MB parts, three at a time. */
export async function uploadFile(file: File, meta: RecMeta & { folderId?: string | null }, onProgress: (f: number) => void): Promise<string> {
  const PART = 2 * 1024 * 1024;
  const n = await api<{ id: string }>('/api/notes', {
    body: { kind: 'import', mime: file.type, filename: file.name, title: meta.title ?? '', context: meta.context ?? '', folderId: meta.folderId ?? null, ...(meta.template !== undefined ? { template: meta.template } : {}) },
  });
  const count = Math.ceil(file.size / PART);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < count) {
      const i = next++;
      await withRetry(() => api(`/api/notes/${n.id}/parts/${i}`, { method: 'PUT', raw: file.slice(i * PART, (i + 1) * PART) }), 5);
      onProgress(++done / count);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  await withRetry(() => api(`/api/notes/${n.id}/finish`, { body: { parts: count } }));
  return n.id;
}
