import { getRun, resumeHook } from "workflow/api";
import { HookNotFoundError } from "workflow/errors";
import { readOrder, tokenOf, type TripEvent } from "@/lib/trips";

export const runtime = "nodejs";
export const maxDuration = 60;

const RUN = /^wrun_[A-Za-z0-9]{10,60}$/;
const gone = () => Response.json({ gone: true });

/** What has happened on a trip since event number `from`. */
export async function GET(request: Request, { params }: { params: Promise<{ run: string }> }) {
  const { run: id } = await params;
  const from = Number(new URL(request.url).searchParams.get("from") ?? 0);
  if (!RUN.test(id) || !Number.isInteger(from) || from < 0) return Response.json({ error: "Bad request." }, { status: 400 });
  const run = getRun(id);
  if (!(await run.exists)) return gone();
  const status = await run.status;
  if (status !== "pending" && status !== "running") return gone(); // over, and its work was picked up or timed out
  const stream = run.getReadable<TripEvent>({ startIndex: from });
  const last = await stream.getTailIndex();
  const events: TripEvent[] = [];
  const reader = stream.getReader();
  try {
    while (from + events.length <= last) {
      const { value, done } = await reader.read();
      if (done) break;
      events.push(value);
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
  return Response.json({ events });
}

/** Tell a trip to go on, skip a stop, stop, or let go of work you've picked up. */
export async function POST(request: Request) {
  const b = (await request.json().catch(() => null)) as { id?: unknown; leg?: unknown } | null;
  const order = readOrder(b);
  if (!order || typeof b?.id !== "string" || typeof b.leg !== "number") return Response.json({ error: "Bad request." }, { status: 400 });
  try {
    await resumeHook(tokenOf(b.id, b.leg), order);
    return Response.json({ ok: true });
  } catch (err) {
    if (HookNotFoundError.is(err)) return gone();
    console.error("trip order failed", err instanceof Error ? err.message : String(err));
    return Response.json({ error: "That didn't get through. Try again." }, { status: 503 });
  }
}
