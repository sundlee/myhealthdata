import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { expect, test, vi } from "vitest";
import { ensureFreshSession, isClockSkewError, isJwtError, isSignedOutError, withAuth } from "../lib/supabase/auth-guard";

const NOW = 1_700_000_000_000;
const sec = (ms: number) => Math.floor(ms / 1000);

function fake(opts: { expiresInMs?: number | null; refreshError?: boolean | Error } = {}) {
  const session = opts.expiresInMs === null ? null : { expires_at: sec(NOW + (opts.expiresInMs ?? 3_600_000)) };
  const refreshSession = vi.fn().mockResolvedValue(
    opts.refreshError
      ? { data: { session: null }, error: opts.refreshError instanceof Error ? opts.refreshError : new AuthApiError("Invalid Refresh Token: Refresh Token Not Found", 400, "refresh_token_not_found") }
      : { data: { session: { expires_at: sec(NOW + 3_600_000) } }, error: null },
  );
  const getSession = vi.fn().mockResolvedValue({ data: { session }, error: null });
  return { sb: { auth: { getSession, refreshSession } } as never, getSession, refreshSession };
}

test("isJwtError", () => {
  for (const m of ["JWT expired", "Invalid JWT", "PGRST301", "PGRST303 x", "Invalid Refresh Token"]) expect(isJwtError(new Error(m))).toBe(true);
  expect(isJwtError(new Error("network down"))).toBe(false);
  expect(isJwtError("JWT expired")).toBe(true);
  expect(isJwtError(null)).toBe(false);
});

test("ensureFreshSession: 세션 없음 -> signed-out", async () => {
  const f = fake({ expiresInMs: null });
  expect(await ensureFreshSession(f.sb, NOW)).toBe("signed-out");
  expect(f.refreshSession).not.toHaveBeenCalled();
});

test("ensureFreshSession: 만료 임박이면 갱신", async () => {
  const f = fake({ expiresInMs: 30_000 });
  expect(await ensureFreshSession(f.sb, NOW)).toBe("ok");
  expect(f.refreshSession).toHaveBeenCalledTimes(1);
});

test("ensureFreshSession: 갱신 실패 -> signed-out", async () => {
  const f = fake({ expiresInMs: -1000, refreshError: true });
  expect(await ensureFreshSession(f.sb, NOW)).toBe("signed-out");
});

test("신선한 세션: fn 한 번, 갱신 없음", async () => {
  const f = fake();
  const fn = vi.fn().mockResolvedValue(7);
  const out = vi.fn();
  expect(await withAuth(f.sb, fn, out, NOW)).toBe(7);
  expect(fn).toHaveBeenCalledTimes(1);
  expect(f.refreshSession).not.toHaveBeenCalled();
  expect(out).not.toHaveBeenCalled();
});

test("만료 임박: 갱신 후 fn", async () => {
  const f = fake({ expiresInMs: 10_000 });
  const fn = vi.fn().mockResolvedValue("x");
  expect(await withAuth(f.sb, fn, vi.fn(), NOW)).toBe("x");
  expect(f.refreshSession).toHaveBeenCalledTimes(1);
  expect(fn).toHaveBeenCalledTimes(1);
});

test("세션 없음: onSignedOut, fn 호출 안 함, sentinel", async () => {
  const f = fake({ expiresInMs: null });
  const fn = vi.fn(), out = vi.fn();
  const err = await withAuth(f.sb, fn, out, NOW).catch((e) => e);
  expect(isSignedOutError(err)).toBe(true);
  expect(out).toHaveBeenCalledTimes(1);
  expect(fn).not.toHaveBeenCalled();
});

test("JWT expired 한 번: 갱신 후 재시도 성공", async () => {
  const f = fake();
  const fn = vi.fn().mockRejectedValueOnce(new Error("JWT expired")).mockResolvedValueOnce("ok");
  const out = vi.fn();
  expect(await withAuth(f.sb, fn, out, NOW)).toBe("ok");
  expect(f.refreshSession).toHaveBeenCalledTimes(1);
  expect(fn).toHaveBeenCalledTimes(2);
  expect(out).not.toHaveBeenCalled();
});

test("JWT 오류 후 갱신 실패: onSignedOut", async () => {
  const f = fake({ refreshError: true });
  const fn = vi.fn().mockRejectedValue(new Error("JWT expired"));
  const out = vi.fn();
  const err = await withAuth(f.sb, fn, out, NOW).catch((e) => e);
  expect(isSignedOutError(err)).toBe(true);
  expect(out).toHaveBeenCalledTimes(1);
  expect(fn).toHaveBeenCalledTimes(1);
});

test("재시도도 JWT 오류: onSignedOut", async () => {
  const f = fake();
  const fn = vi.fn().mockRejectedValue(new Error("JWT expired"));
  const out = vi.fn();
  const err = await withAuth(f.sb, fn, out, NOW).catch((e) => e);
  expect(isSignedOutError(err)).toBe(true);
  expect(fn).toHaveBeenCalledTimes(2);
  expect(out).toHaveBeenCalledTimes(1);
});

test("JWT 아닌 오류: 그대로 던지고 갱신/로그아웃 없음", async () => {
  const f = fake();
  const boom = new Error("boom");
  const out = vi.fn();
  await expect(withAuth(f.sb, () => Promise.reject(boom), out, NOW)).rejects.toBe(boom);
  expect(f.refreshSession).not.toHaveBeenCalled();
  expect(out).not.toHaveBeenCalled();
});

test("갱신이 네트워크 오류로 실패: 로그아웃하지 않고 원래 오류를 던진다", async () => {
  const net = new AuthRetryableFetchError("Failed to fetch", 0);
  const f = fake({ expiresInMs: 10_000, refreshError: net });
  const fn = vi.fn(), out = vi.fn();
  await expect(withAuth(f.sb, fn, out, NOW)).rejects.toBe(net);
  expect(out).not.toHaveBeenCalled();
  expect(fn).not.toHaveBeenCalled();
});

test("갱신이 TypeError(fetch 실패)로 던져도 로그아웃하지 않는다", async () => {
  const f = fake({ expiresInMs: 10_000 });
  const te = new TypeError("Failed to fetch");
  (f.refreshSession as ReturnType<typeof vi.fn>).mockRejectedValue(te);
  const out = vi.fn();
  await expect(withAuth(f.sb, vi.fn(), out, NOW)).rejects.toBe(te);
  expect(out).not.toHaveBeenCalled();
});

test("JWT 오류 후 재시도 경로도 네트워크 오류면 로그아웃하지 않는다", async () => {
  const net = new AuthRetryableFetchError("down", 503);
  const f = fake({ refreshError: net });
  const out = vi.fn();
  await expect(withAuth(f.sb, vi.fn().mockRejectedValue(new Error("JWT expired")), out, NOW)).rejects.toBe(net);
  expect(out).not.toHaveBeenCalled();
});

test("갱신이 400 Invalid Refresh Token: onSignedOut", async () => {
  const f = fake({ expiresInMs: 10_000, refreshError: new AuthApiError("Invalid Refresh Token", 400, "invalid_grant") });
  const out = vi.fn();
  const err = await withAuth(f.sb, vi.fn(), out, NOW).catch((e) => e);
  expect(isSignedOutError(err)).toBe(true);
  expect(out).toHaveBeenCalledTimes(1);
});

test("isClockSkewError", () => {
  expect(isClockSkewError(new Error("JWT issued at future"))).toBe(true);
  expect(isClockSkewError({ message: "JWT issued at future", code: "PGRST303" })).toBe(true);
  expect(isClockSkewError(new Error("JWT expired"))).toBe(false);
});

test("JWT issued at future: 갱신 없이 대기 후 재시도 성공", async () => {
  const f = fake();
  const skew = { message: "JWT issued at future", code: "PGRST303" };
  const fn = vi.fn().mockRejectedValueOnce(skew).mockRejectedValueOnce(skew).mockResolvedValueOnce("ok");
  const wait = vi.fn().mockResolvedValue(undefined);
  const out = vi.fn();
  expect(await withAuth(f.sb, fn, out, NOW, wait)).toBe("ok");
  expect(fn).toHaveBeenCalledTimes(3);
  expect(wait).toHaveBeenCalledTimes(2);
  expect(f.refreshSession).not.toHaveBeenCalled();
  expect(out).not.toHaveBeenCalled();
});

test("JWT issued at future 계속: 로그아웃하지 않고 오류 전달", async () => {
  const f = fake();
  const fn = vi.fn().mockRejectedValue(new Error("JWT issued at future"));
  const wait = vi.fn().mockResolvedValue(undefined);
  const out = vi.fn();
  const err = await withAuth(f.sb, fn, out, NOW, wait).catch((e: Error) => e) as Error;
  expect(err.message).toBe("JWT issued at future");
  expect(fn).toHaveBeenCalledTimes(4);
  expect(f.refreshSession).not.toHaveBeenCalled();
  expect(out).not.toHaveBeenCalled();
});
