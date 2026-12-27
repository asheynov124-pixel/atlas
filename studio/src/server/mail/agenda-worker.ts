import { parentPort, workerData } from 'node:worker_threads';
import { itemsIn } from './calendar-read.js';

/** Reads calendar entries off to the side, because an impossible repeat ("every February 30") would otherwise never let go of the whole server. */
const { files, from, to, tz, first } = workerData as { files: { ics: string; calendar: string }[]; from: number; to: number; tz: string; first: number };
for (let n = first; n < files.length; n++) {
  parentPort!.postMessage({ n, ...itemsIn(files[n].ics, files[n].calendar, from, to, tz) });
}
