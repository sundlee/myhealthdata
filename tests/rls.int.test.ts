import { createClient } from "@supabase/supabase-js";
import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const suite = URL && PUBLISHABLE_KEY ? describe : describe.skip;

const uid = () => crypto.randomUUID();
const rows: Record<string, () => Record<string, unknown>> = {
  meals: () => ({ user_id: uid(), eaten_at: "2026-12-13T12:00:00+09:00", kind: "meal" }),
  meal_items: () => ({ user_id: uid(), meal_id: uid(), position: 0, name: "x" }),
  weights: () => ({ user_id: uid(), measured_on: "2026-12-13", kg: 80 }),
  blood_pressures: () => ({ user_id: uid(), measured_on: "2026-12-13", systolic: 120, diastolic: 80 }),
  day_notes: () => ({ user_id: uid(), date: "2026-12-13", note: "x" }),
  day_tags: () => ({ user_id: uid(), date: "2026-12-13", tags: ["x"] }),
  excluded_foods: () => ({ user_id: uid(), name: "x" }),
  excluded_low_foods: () => ({ user_id: uid(), name: "x" }),
  cgm_readings: () => ({ user_id: uid(), t: "2026-12-13T12:00:00+09:00", g: 100, transmitter_id: "x" }),
  health_daily: () => ({ user_id: uid(), date: "2026-12-13", metric: "steps", value: 1 }),
  uploads: () => ({
    user_id: uid(), kind: "clarity", rows: 1,
    range_from: "2026-12-13T00:00:00+09:00", range_to: "2026-12-13T01:00:00+09:00",
  }),
};

suite("RLS: 로그인 없는 요청", () => {
  const anon = createClient(URL ?? "http://localhost", PUBLISHABLE_KEY ?? "none");
  for (const table of Object.keys(rows)) {
    test(`${table}: 로그인 없이 읽으면 0행`, async () => {
      const { data, error } = await anon.from(table).select("*").limit(1);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });
    test(`${table}: 로그인 없이 쓰기 거부`, async () => {
      const { error } = await anon.from(table).insert(rows[table]());
      expect(error?.code).toBe("42501");
    });
  }
});
