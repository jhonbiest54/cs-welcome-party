import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });

  const { origin } = new URL(request.url);
  const referer = request.headers.get("referer") || "";
  const target = referer.includes("/cr")
    ? `${origin}/cr/login`
    : `${origin}/login`;

  const wantsJson = request.headers
    .get("accept")
    ?.includes("application/json");

  const res = wantsJson
    ? NextResponse.json({ ok: true, redirectTo: target })
    : NextResponse.redirect(target, { status: 303 });

  // Explicitly expire all Supabase auth cookies on the response
  for (const cookie of request.cookies.getAll()) {
    if (cookie.name.startsWith("sb-")) {
      res.cookies.set(cookie.name, "", { maxAge: 0, path: "/" });
    }
  }

  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  return res;
}
