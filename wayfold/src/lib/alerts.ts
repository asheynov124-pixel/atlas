import "server-only";
import { generateVAPIDKeys, sendNotification, type Sub } from "web-push";
import { Moved, cupboard } from "./cupboard";
import { alertFor, type Alert } from "./goals";
import { readGoals } from "./goal-store";

// Alerts on your phone and computers. The server makes the keys they need the first time, and keeps them with the list
// of devices in one private file. What an alert says is locked for the device it goes to: Apple and Google carry it
// without being able to read it.

const PATH = "alerts/v1.json";
const MOST = 12; // devices
const SITE = "https://wayfold-sigma.vercel.app"; // who to ask about these alerts: push services want an address

export const post = { send: sendNotification }; // replaced in tests

type Book = { keys: { publicKey: string; privateKey: string }; to: Sub[] };

async function change(fn: (b: Book) => Book): Promise<Book | null> {
  const box = cupboard();
  if (!box) return null;
  for (let go = 0; ; go++) {
    const found = await box.read(PATH, true);
    const have = found && found !== "same" ? { book: JSON.parse(await new Response(found.body).text()) as Book, tag: found.tag } : null;
    const was = have?.book ?? { keys: generateVAPIDKeys(), to: [] };
    const next = fn(was);
    if (have && next === was) return was;
    try {
      await box.write(PATH, Buffer.from(JSON.stringify(next)), have?.tag ?? null);
      return next;
    } catch (e) {
      if (!(e instanceof Moved) || go >= 6) throw e;
      await new Promise((r) => setTimeout(r, 40 * 2 ** go * (0.5 + Math.random())));
    }
  }
}

/** What a device needs to sign up. */
export const alertKey = async () => (await change((b) => b))?.keys.publicKey ?? null;

// Only the services browsers really use, so this can't be made to call anywhere else.
const HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];

/** A device's address, checked. */
export function readSub(x: unknown): Sub | null {
  const s = x as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const [endpoint, p256dh, auth] = [s?.endpoint, s?.keys?.p256dh, s?.keys?.auth];
  if (typeof endpoint !== "string" || typeof p256dh !== "string" || typeof auth !== "string" || endpoint.length > 1_000) return null;
  if (!/^[\w-]{80,100}=*$/.test(p256dh) || !/^[\w-]{20,30}=*$/.test(auth)) return null;
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && HOSTS.some((h) => h.test(u.hostname)) ? { endpoint, keys: { p256dh, auth } } : null;
  } catch {
    return null;
  }
}

export const addDevice = (s: Sub) => change((b) => ({ ...b, to: [...b.to.filter((x) => x.endpoint !== s.endpoint), s].slice(-MOST) }));
export const dropDevices = (gone: string[]) => change((b) => (b.to.some((x) => gone.includes(x.endpoint)) ? { ...b, to: b.to.filter((x) => !gone.includes(x.endpoint)) } : b));

/** Send an alert to every device, or to one. Gives back how many took it. */
export async function alert(a: Alert, only?: string): Promise<number> {
  const book = await change((b) => b);
  const to = book?.to.filter((s) => !only || s.endpoint === only) ?? [];
  const gone: string[] = [];
  const took = await Promise.all(
    to.map((s) =>
      post
        .send(s, JSON.stringify(a), { vapidDetails: { subject: SITE, ...book!.keys }, TTL: 86_400, urgency: "normal", timeout: 10_000 })
        .then(() => 1)
        .catch((e: { statusCode?: number }) => {
          if (e.statusCode === 404 || e.statusCode === 410) gone.push(s.endpoint); // turned off on the device
          else console.error("alert", e.statusCode ?? "failed");
          return 0;
        }),
    ),
  );
  if (gone.length) await dropDevices(gone);
  return took.reduce<number>((n, x) => n + x, 0);
}

/** Tell you what the check that began at `turn` found, if it's worth a buzz. */
export async function tellGoal(id: string, turn: number): Promise<void> {
  const g = (await readGoals()).find((x) => x.id === id);
  const a = g && alertFor(g, turn);
  if (a) await alert(a);
}
