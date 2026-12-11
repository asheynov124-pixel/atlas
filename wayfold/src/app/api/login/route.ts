import { NextResponse } from "next/server";
import { AUTH_COOKIE, passcodeToken } from "@/lib/auth";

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
  // Small fixed delay to blunt guessing.
  await new Promise((r) => setTimeout(r, 400));
  if (passcode.toLowerCase() !== expected.toLowerCase()) {
    return NextResponse.json({ error: "That passcode didn't open the portal." }, { status: 401 });
  }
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
