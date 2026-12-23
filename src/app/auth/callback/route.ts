import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  // A rejection by the signup hook arrives here as ?error=... with no code.
  // Show a fixed message; never render error_description from the URL.
  if (!code) redirect("/login?error=denied");
  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code); // the token hook can reject here
  redirect(error ? "/login?error=denied" : "/"); // relative, so the browser stays on the host that owns the cookie
}
