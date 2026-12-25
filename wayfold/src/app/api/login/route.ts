import { NextResponse } from "next/server";
import { AUTH_COOKIE, passcodeToken } from "@/lib/auth";
import { Tries, waitText } from "@/lib/tries";

const tries = new Tries();

export async function POST(request: Request) {
  const expected = process.env.WAYFOLD_PASSCODE;
  if (!expected) {
    return NextResponse.json({ error: "No passcode is set on the server." }, { status: 500 });
  }
  let passcode = "";
  try {
    const body = (await request.json()) as { passcode?: unknown };
    passcode = typeof body.passcode === "string" ? body.passcode.trim() : "";
  } catch {
    // fall through with empty passcode
  }
  // Vercel sets this header itself, so it can't be made up by the visitor.
  const who = request.headers.get("x-real-ip") ?? "unknown";
  const wait = tries.start(who);
  if (wait) {
    return NextResponse.json(
      { error: `Too many wrong tries. Wait ${waitText(wait)}, then try again.` },
      { status: 429, headers: { "Retry-After": String(Math.ceil(wait / 1000)) } },
    );
  }
  await new Promise((r) => setTimeout(r, 400));
  if (passcode.toLowerCase() !== expected.toLowerCase()) {
    return NextResponse.json({ error: "That passcode didn't open the portal." }, { status: 401 });
  }
  tries.right(who);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(AUTH_COOKIE, await passcodeToken(expected), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  return res;
}
