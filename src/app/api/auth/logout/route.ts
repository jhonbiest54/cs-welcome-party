import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  const { origin } = new URL(request.url);
  const referer = request.headers.get("referer") || "";
  const target = referer.includes("/cr") ? `${origin}/cr/login` : `${origin}/login`;
  const res = NextResponse.redirect(target, { status: 303 });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
