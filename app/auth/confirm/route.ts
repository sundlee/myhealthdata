import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "../../../lib/supabase/server";

type Failure = { message?: string; code?: string; status?: number } | null;

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const url = req.nextUrl.clone();
  url.search = "";
  // 리다이렉트 대상은 항상 이 앱의 / 또는 /login이다. next 같은 파라미터는 읽지 않는다.
  let path: "code" | "token_hash" | "error-param" | "no-params" = "no-params";
  let failure: Failure = null;
  if (params.has("error") || params.has("error_code")) {
    path = "error-param";
  } else {
    const code = params.get("code");
    const tokenHash = params.get("token_hash");
    const type = params.get("type") as EmailOtpType | null;
    if (code) {
      path = "code";
      const supabase = await createServerSupabase();
      failure = (await supabase.auth.exchangeCodeForSession(code)).error;
    } else if (tokenHash && type) {
      path = "token_hash";
      const supabase = await createServerSupabase();
      failure = (await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
    }
    if ((path === "code" || path === "token_hash") && !failure) {
      url.pathname = "/";
      return NextResponse.redirect(url);
    }
  }
  // 비밀값(code, token_hash, 쿠키 값)은 기록하지 않는다.
  console.error("[auth/confirm]", {
    path,
    hasVerifierCookie: req.cookies.getAll().some((c) => c.name.endsWith("-code-verifier")),
    error: failure?.message,
    code: failure?.code,
    status: failure?.status,
    supabaseError: params.get("error_code"),
  });
  url.pathname = "/login";
  // Supabase는 이미 사용된 링크와 만료된 링크를 모두 otp_expired로 알린다.
  const used = (failure?.code ?? params.get("error_code")) === "otp_expired";
  url.search = used ? "?error=used" : "?error=1";
  return NextResponse.redirect(url);
}
