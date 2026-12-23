import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { supabaseKey, supabaseUrl } from "@/lib/env";

const PUBLIC_PATHS = new Set(["/login", "/auth/callback"]);

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(toSet, headers) {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet)
          response.cookies.set(name, value, options);
        // no-store headers, sent whenever a Set-Cookie carries a session
        for (const [key, value] of Object.entries(headers))
          response.headers.set(key, value);
      },
    },
  });

  // Refreshes if needed and verifies the signature. Nothing may run between the two calls.
  const { data } = await supabase.auth.getClaims();
  if (data || PUBLIC_PATHS.has(request.nextUrl.pathname)) return response;

  // Pages go to the login screen; API and photo requests get a plain 401.
  const denied = /^\/(api|photos)\//.test(request.nextUrl.pathname)
    ? new NextResponse(null, { status: 401 })
    : NextResponse.redirect(new URL("/login", request.url));
  for (const cookie of response.cookies.getAll()) denied.cookies.set(cookie);
  denied.headers.set("Cache-Control", "private, no-store");
  return denied;
}

export const config = {
  // Everything but Next's own files and the two icons in src/app. A new public file gets its exact name here, never an ending.
  matcher: [
    "/((?!_next/static/|_next/image$|icon\\.svg$|apple-icon\\.png$).*)",
  ],
};
