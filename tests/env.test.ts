import { afterEach, expect, test, vi } from "vitest";
import { supabaseEnv } from "../lib/supabase/env";

afterEach(() => vi.unstubAllEnvs());

test("환경 변수가 없으면 변수 이름을 담은 오류", () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "k");
  expect(() => supabaseEnv()).toThrow("NEXT_PUBLIC_SUPABASE_URL 환경 변수가 없습니다.");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
  expect(() => supabaseEnv()).toThrow("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY 환경 변수가 없습니다.");
});
