import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, isAuthed } from "@/lib/auth";
import { addressOf, throttle, tooManyTries } from "@/lib/throttle";

const tries = throttle();

function locked(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Locked. Enter your passcode first." }, { status: 401 });
  }
  const to = request.nextUrl.clone();
  to.pathname = "/login";
  to.search = "";
  return NextResponse.redirect(to);
}

/** Everything except the passcode page and its endpoint needs the passcode cookie. */
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/login" || path === "/api/login") return NextResponse.next();

  const cookie = request.cookies.get(AUTH_COOKIE)?.value;
  if (await isAuthed(cookie)) return NextResponse.next(); // checked first, so other people's tries never hold you up
  if (!cookie) return locked(request);

  // A wrong cookie counts as a try. Clear it, so a browser with an old one sends it only once.
  const address = addressOf(request.headers);
  const wait = tries.wait(address);
  if (!wait) await tries.wrong(address);
  const res = wait ? tooManyTries(wait) : locked(request);
  res.cookies.delete(AUTH_COOKIE);
  return res;
}

// Trips run on Vercel's own calls to this one address, which it checks itself.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|icon-192.png|icon-512.png|sw.js|apple-touch-icon.png|manifest.webmanifest|.well-known/workflow/v1/flow).*)"],
};
