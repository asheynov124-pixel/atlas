import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { localRequest } from "@/lib/guard";
import { helmToken, sessionCookieName } from "@/lib/session";

export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    const blocked = localRequest(request);
    if (blocked) return blocked;
    return NextResponse.next();
  }
  const response = NextResponse.next();
  const token = helmToken();
  if (request.cookies.get(sessionCookieName())?.value !== token) {
    const published = (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
    response.cookies.set({
      name: sessionCookieName(),
      value: token,
      httpOnly: true,
      sameSite: "strict",
      secure: published || request.nextUrl.protocol === "https:",
      path: "/",
    });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
