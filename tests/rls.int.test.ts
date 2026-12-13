import { createClient } from "@supabase/supabase-js";
import { loadEnv } from "vite";
import { expect, test, describe } from "vitest";

const env = { ...loadEnv("test", process.cwd(), ""), ...process.env };
const URL = env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLISHABLE_KEY = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const suite = URL && PUBLISHABLE_KEY ? describe : describe.skip;

suite("RLS: 로그인 없는 요청", () => {
  const anon = createClient(URL ?? "http://localhost", PUBLISHABLE_KEY ?? "none");
  for (const table of ["meals", "meal_items", "weights", "day_notes", "cgm_readings", "health_daily", "uploads"]) {
    test(`${table}: 로그인 없이 읽으면 0행`, async () => {
      const { data } = await anon.from(table).select("*").limit(1);
      expect(data ?? []).toHaveLength(0);
    });
  }
  test("로그인 없이 쓰기 거부", async () => {
    const { error } = await anon.from("weights").insert({ measured_on: "2026-12-13", kg: 80 });
    expect(error).not.toBeNull();
  });
});
