import type { Segment } from './types.js';

/** 75 -> "1:15", 3725 -> "1:02:05". */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(r).padStart(2, '0')}`;
}

/** "[mm:ss]" or "[h:mm:ss]" to seconds; null when it is not a timestamp. */
export function parseClock(text: string): number | null {
  const m = /^\[?(?:(\d+):)?(\d{1,2}):(\d{2})\]?$/.exec(text.trim());
  if (!m) return null;
  return (m[1] ? Number(m[1]) * 3600 : 0) + Number(m[2]) * 60 + Number(m[3]);
}

/** "1 h 4 min", "12 min", "45 s". */
export function duration(sec: number): string {
  const s = Math.round(sec);
  if (s < 60) return `${s} s`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

export function speakerName(id: string | undefined, names: Record<string, string>): string {
  if (!id) return '';
  return names[id]?.trim() || `Speaker ${id}`;
}

/** Plain transcript with timestamps, for prompts and exports. */
export function transcriptText(segments: Segment[], names: Record<string, string>, stamps = true): string {
  return segments
    .map((g) => {
      const who = g.spk ? `${speakerName(g.spk, names)}: ` : '';
      return `${stamps ? `[${clock(g.s)}] ` : ''}${who}${g.t}`;
    })
    .join('\n');
}

const pad3 = (n: number) => String(n).padStart(3, '0');
function subClock(sec: number, sep: ',' | '.'): string {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${pad3(ms % 1000)}`;
}

export function toSrt(segments: Segment[], names: Record<string, string>): string {
  return segments
    .map((g, i) => {
      const who = g.spk ? `${speakerName(g.spk, names)}: ` : '';
      return `${i + 1}\n${subClock(g.s, ',')} --> ${subClock(Math.max(g.e, g.s + 0.5), ',')}\n${who}${g.t}\n`;
    })
    .join('\n');
}

export function toVtt(segments: Segment[], names: Record<string, string>): string {
  const cues = segments.map((g) => {
    const who = g.spk ? `<v ${speakerName(g.spk, names)}>` : '';
    return `${subClock(g.s, '.')} --> ${subClock(Math.max(g.e, g.s + 0.5), '.')}\n${who}${g.t}`;
  });
  return `WEBVTT\n\n${cues.join('\n\n')}\n`;
}

/** Filesystem-safe name for downloads. */
export function fileName(title: string, ext: string): string {
  const base = title.replace(/[^\w\s.-]+/g, '').trim().replace(/\s+/g, ' ').slice(0, 80) || 'Earshot';
  return `${base}.${ext}`;
}

/** 1536 -> "2 KB", 5_400_000 -> "5.4 MB", 1_300_000_000 -> "1.3 GB". */
export function bytes(n: number): string {
  if (n < 1000) return `${Math.round(n)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1000;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}
