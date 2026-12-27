import type { NextRequest } from "next/server";
import { AUTH_COOKIE, isAuthed } from "@/lib/auth";
import { Busy, Full, Moved, cupboard } from "@/lib/cupboard";

export const runtime = "nodejs";

// Keeps locked records for your devices: put one in, take one out, throw some away.
// The browser locks them first (lib/locker.ts), so nothing here can be read on the server.

const MOST = 4_400_000; // bytes in one record. Vercel stops requests at 4.5 MB.
const A_MINUTE = 60; // saves. A stuck device mustn't use up the month's allowance.
const NAME = /^(head|p\/[a-z0-9]{8,40}|f\/[a-z0-9]{4,40})$/;

const say = (error: string, status: number) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

let saves: number[] = [];

async function open(req: NextRequest) {
  if (!(await isAuthed(req.cookies.get(AUTH_COOKIE)?.value))) return say("Locked. Enter your passcode first.", 401);
  const box = cupboard();
  if (!box) return say("This server has nowhere to keep synced chats.", 501);
  const space = req.nextUrl.searchParams.get("space") ?? "";
  if (!/^[0-9a-f]{32}$/.test(space)) return say("Bad request.", 400);
  return { box, at: (name: string) => `v1/${space}/${name}` };
}

function wrong(e: unknown) {
  if (e instanceof Moved) return say("Another device saved first.", 412);
  if (e instanceof Full) return say("The free storage for this month is used up.", 507);
  if (e instanceof Busy) return say("Too many at once. Try again in a minute.", 429);
  console.error("sync", e instanceof Error ? e.name : "failed");
  return say("Storage didn't answer.", 502);
}

export async function GET(req: NextRequest) {
  const o = await open(req);
  if (o instanceof Response) return o;
  const name = req.nextUrl.searchParams.get("name") ?? "";
  if (!NAME.test(name)) return say("Bad request.", 400);
  try {
    const found = await o.box.read(o.at(name), name === "head", req.headers.get("x-have") ?? undefined);
    if (!found) return say("Nothing here.", 404);
    if (found === "same") return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    return new Response(found.body, { headers: { "Content-Type": "application/octet-stream", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store, no-transform", "x-tag": found.tag } });
  } catch (e) {
    return wrong(e);
  }
}

export async function PUT(req: NextRequest) {
  const o = await open(req);
  if (o instanceof Response) return o;
  const name = req.nextUrl.searchParams.get("name") ?? "";
  if (!NAME.test(name)) return say("Bad request.", 400);
  const now = Date.now();
  saves = saves.filter((t) => now - t < 60_000);
  if (saves.length >= A_MINUTE) return wrong(new Busy());
  if (Number(req.headers.get("content-length") ?? 0) > MOST) return say("Too big.", 413);
  const data = Buffer.from(await req.arrayBuffer());
  if (!data.length || data.length > MOST) return say("Too big.", 413);
  saves.push(now);
  // The head is shared, so it changes only if nobody else changed it. Everything else has a name of its own.
  const was = name === "head" ? req.headers.get("x-was") : undefined;
  try {
    return Response.json({ tag: await o.box.write(o.at(name), data, was) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return wrong(e);
  }
}

/** `names`: which records to throw away, or "all" for everything kept under this sync code. */
export async function DELETE(req: NextRequest) {
  const o = await open(req);
  if (o instanceof Response) return o;
  const { names } = (await req.json().catch(() => ({}))) as { names?: unknown };
  try {
    if (names === "all") await o.box.clear(o.at(""));
    else if (Array.isArray(names) && names.length <= 1000 && names.every((n): n is string => typeof n === "string" && n !== "head" && NAME.test(n))) await o.box.remove(names.map(o.at));
    else return say("Bad request.", 400);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return wrong(e);
  }
}
