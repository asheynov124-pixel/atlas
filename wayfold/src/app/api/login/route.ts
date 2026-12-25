import { NextResponse } from "next/server";
import { AUTH_COOKIE, isPasscode, passcodeToken, setPasscode } from "@/lib/auth";
import { addressOf, throttle, tooManyTries } from "@/lib/throttle";

export const runtime = "nodejs";

const tries = throttle();

export async function POST(request: Request) {
  const expected = setPasscode();
  if (!expected) {
    return NextResponse.json({ error: "No passcode is set on the server." }, { status: 500 });
  }
  let passcode = "";
  try {
    const body = (await request.json()) as { passcode?: unknown };
    passcode = typeof body.passcode === "string" ? body.passcode : "";
  } catch {
    // fall through with empty passcode
  }
  const address = addressOf(request.headers);
  const wait = tries.wait(address);
  if (wait) return tooManyTries(wait); // without looking at the passcode, so a guess learns nothing
  if (!isPasscode(passcode)) {
    await tries.wrong(address);
    return NextResponse.json({ error: "That passcode didn't open the portal." }, { status: 401 });
  }
  tries.right(address);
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
