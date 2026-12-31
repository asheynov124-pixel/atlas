import { addDevice, alert, alertKey, dropDevices, readSub } from "@/lib/alerts";

export const runtime = "nodejs";

const answer = (x: object, status = 200) => Response.json(x, { status, headers: { "Cache-Control": "no-store" } });
const failed = (e: unknown) => (console.error("alerts", e instanceof Error ? e.name : "failed"), answer({ error: "That didn’t get through. Try again in a moment." }, 503));

export async function GET() {
  try {
    const key = await alertKey();
    return key ? answer({ key }) : answer({ error: "This server can’t send alerts." }, 501);
  } catch (e) {
    return failed(e);
  }
}

/** Turn alerts on or off for one device. Turning them on sends the first one, so you see that they work. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { do?: unknown; to?: unknown; hush?: unknown } | null;
  const to = readSub(b?.to);
  if (!to) return answer({ error: "This browser’s alerts aren’t supported." }, 400);
  try {
    if (b?.do === "off") return await dropDevices([to.endpoint]), answer({ ok: true });
    if (b?.do !== "on") return answer({ error: "Bad request." }, 400);
    await addDevice(to);
    if (b.hush) return answer({ ok: true });
    const took = await alert({ title: "Alerts are on", body: "You’ll hear from On it when there’s news or something to decide.", url: "/#/kept", tag: "hello" }, to.endpoint);
    return took ? answer({ ok: true }) : answer({ error: "Alerts are set up, but the first one didn’t go through. Try once more." });
  } catch (e) {
    return failed(e);
  }
}
