// 지난 기록(data/legacy/*.csv)을 Supabase로 옮긴다. 사용법: node scripts/import-legacy.ts [--dry-run]
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { toTimestamptz } from "../lib/db/convert.ts";
import { legacyMeals, parseCsvObjects, type LegacyMeal } from "../lib/core/legacy.ts";

const dryRun = process.argv.includes("--dry-run");

const mealRows = parseCsvObjects(readFileSync("data/legacy/meals.csv", "utf8"));
const dayRows = parseCsvObjects(readFileSync("data/legacy/days.csv", "utf8"));

// glucose 열은 읽지 않는다.
const meals: LegacyMeal[] = mealRows.flatMap(r =>
  legacyMeals({ id: r.id, date: r.date, hour: Number(r.hour), type: r.type, food: r.food }));
const weights = dayRows
  .filter(r => r.weight.trim() !== "")
  .map(r => ({ measured_on: r.date, measured_time: null, kg: Number(r.weight), legacy_key: "w-" + r.date }));
const notes = dayRows.filter(r => r.note.trim() !== "").map(r => ({ date: r.date, note: r.note.trim() }));

function report() {
  const itemCount = meals.reduce((n, m) => n + m.items.length, 0);
  const names = [...new Set(meals.flatMap(m => m.items.map(i => i.name)))].sort((a, b) => a.localeCompare(b, "ko"));
  console.log(
    `식사 ${meals.filter(m => m.kind === "meal").length}건, 약·영양제 ${meals.filter(m => m.kind === "supplement").length}건, ` +
    `항목 ${itemCount}개, 체중 ${weights.length}건, 메모 ${notes.length}건`);
  console.log(names.join("\n"));
}

function chunks<T>(list: T[], size = 200): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function run() {
  process.loadEnvFile(".env.local");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error(".env.local에 NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY가 필요하다");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: list, error: userErr } = await db.auth.admin.listUsers();
  if (userErr) throw userErr;
  if (list.users.length !== 1) throw new Error(`사용자가 정확히 1명이어야 한다 (현재 ${list.users.length}명)`);
  const userId = list.users[0].id;

  const idByKey = new Map<string, string>();
  for (const part of chunks(meals)) {
    const { data, error } = await db.from("meals").upsert(
      part.map(m => ({
        user_id: userId,
        eaten_at: toTimestamptz(m.eatenAt),
        kind: m.kind,
        time_precise: false,
        unknown: m.unknown,
        legacy_key: m.legacyKey,
      })),
      { onConflict: "legacy_key" },
    ).select("id, legacy_key");
    if (error) throw error;
    for (const row of data) idByKey.set(row.legacy_key, row.id);
  }

  const mealIds = [...idByKey.values()];
  for (const part of chunks(mealIds)) {
    const { error } = await db.from("meal_items").delete().in("meal_id", part);
    if (error) throw error;
  }
  const itemRows = meals.flatMap(m => m.items.map((it, position) => ({
    user_id: userId, meal_id: idByKey.get(m.legacyKey)!, position, name: it.name, amount: it.amount,
  })));
  for (const part of chunks(itemRows)) {
    const { error } = await db.from("meal_items").insert(part);
    if (error) throw error;
  }

  for (const part of chunks(weights)) {
    const { error } = await db.from("weights").upsert(part.map(w => ({ ...w, user_id: userId })), { onConflict: "legacy_key" });
    if (error) throw error;
  }
  for (const part of chunks(notes)) {
    const { error } = await db.from("day_notes").upsert(part.map(n => ({ ...n, user_id: userId })), { onConflict: "user_id,date" });
    if (error) throw error;
  }
}

if (!dryRun) await run();
report();
