import { isAuthApiError, isAuthRetryableFetchError, type SupabaseClient } from "@supabase/supabase-js";

type AuthClient = Pick<SupabaseClient, "auth">;

const EXPIRY_MARGIN_MS = 60_000;
const JWT_RE = /jwt expired|invalid jwt|PGRST301|PGRST303|refresh token/i;

/** 세션이 끝나 로그인 화면으로 이동 중임을 알리는 오류. UI는 이 오류를 표시하지 않는다. */
export class SignedOutError extends Error {
  constructor() {
    super("signed-out");
    this.name = "SignedOutError";
  }
}
export const isSignedOutError = (e: unknown): boolean => e instanceof SignedOutError;

export function isJwtError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : typeof e === "string" ? e : (e as { message?: unknown } | null)?.message;
  return typeof msg === "string" && JWT_RE.test(msg);
}

const AUTH_FAIL_RE = /refresh token|invalid grant|session.*(missing|not found)/i;

/** 갱신 토큰이 더 이상 쓸 수 없는 오류인가. 네트워크/서버 일시 오류는 아니다. */
function isAuthFailure(e: unknown): boolean {
  if (isAuthRetryableFetchError(e)) return false;
  if (isAuthApiError(e) && [400, 401, 403].includes(e.status)) return true;
  return e instanceof Error && !(e instanceof TypeError) && AUTH_FAIL_RE.test(e.message);
}

/** true: 갱신됨, false: 로그아웃 상태. 네트워크 오류는 원래 오류 그대로 던진다. */
async function refresh(sb: AuthClient): Promise<boolean> {
  let res;
  try {
    res = await sb.auth.refreshSession();
  } catch (e) {
    if (isAuthFailure(e)) return false;
    throw e;
  }
  if (res.error) {
    if (isAuthFailure(res.error)) return false;
    throw res.error;
  }
  return !!res.data.session;
}

export async function ensureFreshSession(sb: AuthClient, now = Date.now()): Promise<"ok" | "signed-out"> {
  const { data } = await sb.auth.getSession();
  const s = data.session;
  if (!s) return "signed-out";
  if ((s.expires_at ?? 0) * 1000 - now < EXPIRY_MARGIN_MS) return (await refresh(sb)) ? "ok" : "signed-out";
  return "ok";
}

export const goToLogin = () => window.location.assign("/login");

export async function withAuth<T>(
  sb: AuthClient, fn: () => Promise<T>, onSignedOut: () => void = goToLogin, now = Date.now(),
): Promise<T> {
  const out = (): never => { onSignedOut(); throw new SignedOutError(); };
  if ((await ensureFreshSession(sb, now)) === "signed-out") return out();
  try {
    return await fn();
  } catch (e) {
    if (!isJwtError(e)) throw e;
  }
  if (!(await refresh(sb))) return out();
  try {
    return await fn();
  } catch (e) {
    if (isJwtError(e)) return out();
    throw e;
  }
}
