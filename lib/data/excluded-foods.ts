import type { SupabaseClient } from "@supabase/supabase-js";
import { paged } from "./log";

function check({ error }: { error: { message: string } | null }): void {
  if (error) throw new Error(error.message);
}

/** "혈당을 많이 올린 음식" 목록에서 뺄 음식 이름. */
export async function loadExcludedFoods(sb: SupabaseClient): Promise<string[]> {
  const rows = await paged<{ name: string }>((a, b) => sb.from("excluded_foods").select("name").order("name").range(a, b));
  return rows.map((r) => r.name);
}

/** 이미 있으면 그대로 둔다. */
export async function addExcludedFood(sb: SupabaseClient, name: string): Promise<void> {
  check(await sb.from("excluded_foods").upsert({ name }, { onConflict: "user_id,name", ignoreDuplicates: true }));
}

export async function removeExcludedFood(sb: SupabaseClient, name: string): Promise<void> {
  check(await sb.from("excluded_foods").delete().eq("name", name));
}
