import type { SupabaseClient } from "@supabase/supabase-js";
import { paged } from "./log";

function check({ error }: { error: { message: string } | null }): void {
  if (error) throw new Error(error.message);
}

/** 연관성 화면의 목록. high는 "혈당을 많이 올린 음식", low는 "혈당을 거의 올리지 않은 음식"이다. */
export type FoodList = "high" | "low";
const TABLES: Record<FoodList, string> = { high: "excluded_foods", low: "excluded_low_foods" };

/** 그 목록에서 뺄 음식 이름. */
export async function loadExcludedFoods(sb: SupabaseClient, list: FoodList): Promise<string[]> {
  const rows = await paged<{ name: string }>((a, b) => sb.from(TABLES[list]).select("name").order("name").range(a, b));
  return rows.map((r) => r.name);
}

/** 이미 있으면 그대로 둔다. */
export async function addExcludedFood(sb: SupabaseClient, list: FoodList, name: string): Promise<void> {
  check(await sb.from(TABLES[list]).upsert({ name }, { onConflict: "user_id,name", ignoreDuplicates: true }));
}

export async function removeExcludedFood(sb: SupabaseClient, list: FoodList, name: string): Promise<void> {
  check(await sb.from(TABLES[list]).delete().eq("name", name));
}
