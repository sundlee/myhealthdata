import type { SupabaseClient } from "@supabase/supabase-js";
import type { HealthData, Reading } from "../core/process";
import { healthToRows, readingToRow, toTimestamptz } from "../db/convert";

export const CHUNK = 1000;

/** 한 묶음을 저장할 때마다 저장한 행 수와 전체 행 수를 알린다. */
export type OnProgress = (done: number, total: number) => void;

function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

async function upsertChunks(
  sb: SupabaseClient, table: string, rows: object[], onConflict: string, onProgress?: OnProgress,
) {
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await sb.from(table).upsert(rows.slice(i, i + CHUNK), { onConflict });
    check(error);
    onProgress?.(Math.min(i + CHUNK, rows.length), rows.length);
  }
}

export async function uploadClarity(
  sb: SupabaseClient, readings: Reading[], onProgress?: OnProgress,
): Promise<{ rows: number; from: string; to: string }> {
  if (!readings.length) throw new Error("저장할 혈당 측정값이 없습니다.");
  // 같은 t가 한 묶음에 두 번 있으면 upsert가 실패한다. t마다 마지막 값만 남긴다.
  const byT = new Map<number, Reading>();
  for (const r of readings) byT.set(r.t, r);
  readings = [...byT.values()];
  await upsertChunks(sb, "cgm_readings", readings.map(readingToRow), "user_id,t", onProgress);
  let min = Infinity, max = -Infinity;
  for (const r of readings) { if (r.t < min) min = r.t; if (r.t > max) max = r.t; }
  const from = toTimestamptz(min), to = toTimestamptz(max);
  const { error } = await sb.from("uploads").insert([
    { kind: "clarity", rows: readings.length, range_from: from, range_to: to, export_day: null },
  ]);
  check(error);
  return { rows: readings.length, from, to };
}

export async function uploadHealth(
  sb: SupabaseClient, h: HealthData, onProgress?: OnProgress,
): Promise<{ rows: number; exportDay: string | null }> {
  const rows = healthToRows(h);
  if (!rows.length) throw new Error("저장할 건강 데이터가 없습니다.");
  await upsertChunks(sb, "health_daily", rows, "user_id,date,metric", onProgress);
  let min: string | null = null, max: string | null = null;
  for (const r of rows) {
    if (min === null || r.date < min) min = r.date;
    if (max === null || r.date > max) max = r.date;
  }
  const at = (d: string | null) => (d ? `${d}T00:00:00+09:00` : null);
  const { error } = await sb.from("uploads").insert([
    { kind: "health", rows: rows.length, range_from: at(min), range_to: at(max), export_day: h.exportDay },
  ]);
  check(error);
  return { rows: rows.length, exportDay: h.exportDay };
}
