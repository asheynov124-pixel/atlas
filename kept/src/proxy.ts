import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * Runs before every page: refreshes the Supabase session cookie and sends signed-out visitors to /signin.
 * Webhooks, cron/admin routes (which check their own secrets), setup, sign-in and static files are public.
 */
const PUBLIC_PREFIXES = ["/signin", "/setup", "/api/"];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return response; // not configured yet (bare deploy before keys)

  const supabase = createServerClient(url, anon, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`));

  if (!data.user && !isPublic) {
    const to = request.nextUrl.clone();
    to.pathname = "/signin";
    to.search = path === "/" ? "" : `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return NextResponse.redirect(to);
  }
  return response;
}

export const config = {
  matcher: [
    // Everything except Next internals, webhooks/cron/admin (no session needed, and webhooks must answer fast),
    // the manifest and image/icon files.
    "/((?!_next/static|_next/image|api/webhooks|api/cron|api/admin|manifest.webmanifest|favicon|icon-|apple-touch-icon|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)",
  ],
};
