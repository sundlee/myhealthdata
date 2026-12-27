import type { SupabaseClient } from "@supabase/supabase-js";
import type { HealthData, Reading } from "../core/process";
import type { BloodPressureIn, MealIn, WeightIn } from "../core/types";
import { snapToSensor, windowStart } from "../core/window";
import { fromTimestamptz, kstDate, rowsToHealth, rowToReading, toTimestamptz } from "../db/convert";
import type { BloodPressureRow, CgmRow, DayNoteRow, HealthRow, MealItemRow, MealRow, WeightRow } from "../db/types";
import { CHUNK } from "./upload";

export interface Loaded {
  readings: Reading[];
  health: HealthData | null;
  meals: MealIn[];
  weights: WeightIn[];
  bloodPressures: BloodPressureIn[];
  notes: Record<string, string>;
  /** 날짜(YYYY-MM-DD)별 태그 */
  dayTags: Record<string, string[]>;
}

type MealWithItems = Pick<MealRow, "id" | "eaten_at" | "kind" | "time_precise" | "unknown" | "note" | "bookmarked" | "tags"> & {
  meal_items: Pick<MealItemRow, "position" | "name" | "amount">[] | null;
};

function rows<T>({ data, error }: { data: unknown; error: { message: string } | null }): T[] {
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

/** 한 번에 보내는 요청 수 */
const PARALLEL = 6;
type Page = PromiseLike<{ data: unknown; error: { message: string } | null; count: number | null }>;

/** 서버가 한 번에 1000행까지만 주므로 나눠 읽는다. 첫 응답의 전체 행 수로 나머지를 동시에 요청한다. */
async function readAll<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const first = await page(0, CHUNK - 1);
  const out = rows<T>(first);
  if (out.length < CHUNK) return out;
  if (first.count == null) throw new Error("전체 행 수를 확인하지 못했습니다.");
  const starts: number[] = [];
  for (let i = CHUNK; i < first.count; i += CHUNK) starts.push(i);
  for (let i = 0; i < starts.length; i += PARALLEL) {
    const got = await Promise.all(starts.slice(i, i + PARALLEL).map(s => page(s, s + CHUNK - 1)));
    for (const g of got) for (const r of rows<T>(g)) out.push(r);
  }
  return out;
}

/** 최근 90일(경계에 걸린 센서는 처음부터)의 혈당, 건강, 식사, 체중, 혈압, 메모를 읽는다. */
export async function loadWindow(sb: SupabaseClient, nowNaive: number): Promise<Loaded> {
  const boundary = windowStart(nowNaive);

  // 경계 뒤 첫 측정값과 그 센서의 첫 측정값
  const [first] = rows<Pick<CgmRow, "t" | "transmitter_id">>(await sb.from("cgm_readings")
    .select("t, transmitter_id").gte("t", toTimestamptz(boundary)).order("t").limit(1));
  let firstOfTid: number | null = null;
  if (first) {
    const [f] = rows<Pick<CgmRow, "t">>(await sb.from("cgm_readings")
      .select("t").eq("transmitter_id", first.transmitter_id).order("t").limit(1));
    if (f) firstOfTid = fromTimestamptz(f.t);
  }
  const start = snapToSensor(boundary, first ? { t: fromTimestamptz(first.t), tid: first.transmitter_id } : null, firstOfTid);
  const startTs = toTimestamptz(start), startDay = kstDate(start);

  const [cgmRows, healthRows, mealRows, weightRows, priorWeight, pressureRows, noteRows, dayTagRows, uploadRows] = await Promise.all([
    readAll<CgmRow>((a, b) => sb.from("cgm_readings").select("t, g, transmitter_id, transmitter_secs", { count: "exact" })
      .gte("t", startTs).order("t").range(a, b)),
    readAll<HealthRow>((a, b) => sb.from("health_daily").select("date, metric, value", { count: "exact" })
      .gte("date", startDay).order("date").order("metric").range(a, b)),
    readAll<MealWithItems>((a, b) => sb.from("meals")
      .select("id, eaten_at, kind, time_precise, unknown, note, bookmarked, tags, meal_items(position, name, amount)", { count: "exact" })
      .gte("eaten_at", startTs).order("eaten_at").order("id").range(a, b)),
    sb.from("weights").select("measured_on, measured_time, kg").gte("measured_on", startDay)
      .order("measured_on").then(rows<Pick<WeightRow, "measured_on" | "measured_time" | "kg">>),
    // 구간 첫날에 체중이 없을 때 이어 쓸 직전 체중. 같은 날에는 가장 이른 것을 고른다.
    sb.from("weights").select("measured_on, measured_time, kg").lt("measured_on", startDay)
      .order("measured_on", { ascending: false }).order("measured_time", { ascending: true, nullsFirst: true }).limit(1)
      .then(rows<Pick<WeightRow, "measured_on" | "measured_time" | "kg">>),
    sb.from("blood_pressures").select("measured_on, measured_time, systolic, diastolic, pulse, note").gte("measured_on", startDay)
      .order("measured_on").order("measured_time", { nullsFirst: true }).then(rows<Omit<BloodPressureRow, "id">>),
    sb.from("day_notes").select("date, note").gte("date", startDay).then(rows<DayNoteRow>),
    sb.from("day_tags").select("date, tags").gte("date", startDay).then(rows<{ date: string; tags: string[] }>),
    sb.from("uploads").select("export_day").eq("kind", "health").then(rows<{ export_day: string | null }>),
  ]);

  const readings: Reading[] = cgmRows.map(rowToReading);
  const health = healthRows.length
    ? rowsToHealth(healthRows.map(r => ({ ...r, value: Number(r.value) })), uploadRows.reduce<string | null>((m, u) => (u.export_day && (!m || u.export_day > m) ? u.export_day : m), null))
    : null;
  const meals: MealIn[] = mealRows.map(m => ({
    id: m.id,
    eatenAt: fromTimestamptz(m.eaten_at),
    kind: m.kind,
    timePrecise: m.time_precise,
    unknown: m.unknown,
    note: m.note,
    bookmarked: m.bookmarked,
    tags: m.tags,
    items: (m.meal_items ?? []).slice().sort((a, b) => a.position - b.position)
      .map(it => ({ name: it.name, amount: it.amount })),
  }));
  const weights: WeightIn[] = [...priorWeight, ...weightRows].map(w => ({
    date: w.measured_on, time: w.measured_time ? w.measured_time.slice(0, 5) : null, kg: Number(w.kg),
  }));
  const bloodPressures: BloodPressureIn[] = pressureRows.map(b => ({
    date: b.measured_on, time: b.measured_time ? b.measured_time.slice(0, 5) : null,
    systolic: b.systolic, diastolic: b.diastolic, pulse: b.pulse, note: b.note,
  }));
  const notes: Record<string, string> = {};
  for (const n of noteRows) notes[n.date] = n.note;

  return { readings, health, meals, weights, bloodPressures, notes, dayTags: Object.fromEntries(dayTagRows.map(d => [d.date, d.tags])) };
}
