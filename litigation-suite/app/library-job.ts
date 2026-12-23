// Builds the case-law library in a process of its own, so the app's window stays responsive for the hours it takes.
// It reports each step to the app and can be stopped and started again: finished steps are kept.
import { buildLibrary, libraryDir, openBulk, snapshotToBuild } from "../src/library.ts";

type Port = { postMessage(m: unknown): void };
const port = (process as unknown as { parentPort?: Port }).parentPort;
const say = (m: { log?: string; done?: string; error?: string }) => (port ? port.postMessage(m) : console.log(m.log ?? m.done ?? m.error));

try {
  const snapshot = await snapshotToBuild();
  say({ log: `Reading Free Law Project's ${snapshot} files` });
  const m = await buildLibrary({ dir: libraryDir(), snapshot, open: openBulk(snapshot), log: (l) => say({ log: l }) });
  say({ done: `${m.clusters.toLocaleString()} decisions and ${m.edges.toLocaleString()} citing links, through ${m.snapshot}.` });
} catch (e) {
  say({ error: String((e as Error)?.message ?? e) });
  process.exitCode = 1;
}
