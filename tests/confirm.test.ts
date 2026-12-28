import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = {
  exchangeCodeForSession: vi.fn(),
  verifyOtp: vi.fn(),
};
vi.mock("../lib/supabase/server", () => ({
  createServerSupabase: async () => ({ auth }),
}));

import { GET } from "../app/auth/confirm/route";

const call = (qs: string) => GET(new NextRequest(`http://localhost:3000/auth/confirm${qs}`));
const target = (res: Response) => {
  const u = new URL(res.headers.get("location")!);
  return u.origin + u.pathname + u.search;
};

describe("auth/confirm", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    auth.exchangeCodeForSession.mockReset();
    auth.verifyOtp.mockReset();
  });

  it("code 교환에 성공하면 /로 보낸다", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    const res = await call("?code=abc");
    expect(res.status).toBe(307);
    expect(target(res)).toBe("http://localhost:3000/");
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith("abc");
  });

  it("code 교환에 실패하면 /login?error=1로 보낸다", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: { message: "bad" } });
    expect(target(await call("?code=abc"))).toBe("http://localhost:3000/login?error=1");
  });

  it("code 교환 실패를 비밀값 없이 기록한다", async () => {
    const spy = vi.mocked(console.error);
    spy.mockClear();
    auth.exchangeCodeForSession.mockResolvedValue({ error: { message: "bad", code: "x", status: 400 } });
    await call("?code=SECRETCODE");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(spy.mock.calls[0])).not.toContain("SECRETCODE");
    expect(spy.mock.calls[0][1]).toMatchObject({ path: "code", hasVerifierCookie: false, error: "bad" });
  });

  it("token_hash 검증에 성공하면 /로 보낸다", async () => {
    auth.verifyOtp.mockResolvedValue({ error: null });
    const res = await call("?token_hash=h&type=email");
    expect(target(res)).toBe("http://localhost:3000/");
    expect(auth.verifyOtp).toHaveBeenCalledWith({ type: "email", token_hash: "h" });
  });

  it("error 파라미터가 있으면 code가 있어도 /login?error=1로 보낸다", async () => {
    const res = await call("?error=access_denied&error_code=bad_oauth_state&code=abc");
    expect(target(res)).toBe("http://localhost:3000/login?error=1");
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("이미 사용되었거나 만료된 링크이면 /login?error=used로 보낸다", async () => {
    const res = await call("?error=access_denied&error_code=otp_expired&code=abc");
    expect(target(res)).toBe("http://localhost:3000/login?error=used");
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
    auth.verifyOtp.mockResolvedValue({ error: { message: "bad", code: "otp_expired", status: 403 } });
    expect(target(await call("?token_hash=h&type=email"))).toBe("http://localhost:3000/login?error=used");
  });

  it("파라미터가 없으면 /login?error=1로 보낸다", async () => {
    expect(target(await call(""))).toBe("http://localhost:3000/login?error=1");
  });

  it("next 파라미터는 무시한다", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    const ok = await call("?code=abc&next=https://evil.example");
    expect(target(ok)).toBe("http://localhost:3000/");
    const bad = await call("?next=https://evil.example");
    expect(target(bad)).toBe("http://localhost:3000/login?error=1");
  });
});
