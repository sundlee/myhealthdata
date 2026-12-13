import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "../../../lib/supabase/server";

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const url = req.nextUrl.clone();
  url.search = "";
  // 리다이렉트 대상은 항상 이 앱의 / 또는 /login이다. next 같은 파라미터는 읽지 않는다.
  if (!params.has("error") && !params.has("error_code")) {
    const code = params.get("code");
    const tokenHash = params.get("token_hash");
    const type = params.get("type") as EmailOtpType | null;
    let ok = false;
    if (code) {
      const supabase = await createServerSupabase();
      ok = !(await supabase.auth.exchangeCodeForSession(code)).error;
    } else if (tokenHash && type) {
      const supabase = await createServerSupabase();
      ok = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
    }
    if (ok) {
      url.pathname = "/";
      return NextResponse.redirect(url);
    }
  }
  url.pathname = "/login";
  url.search = "?error=1";
  return NextResponse.redirect(url);
}
