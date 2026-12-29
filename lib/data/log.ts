import type { SupabaseClient } from "@supabase/supabase-js";
import { mealRises, normalizeName, WINDOW_MIN, BASELINE_MIN, type MealRise } from "../core/insights";
import { splitSensors } from "../core/process";
import type { BloodPressureIn, BloodPressureValues, WeightIn } from "../core/types";
import { fromTimestamptz, rowToReading, toTimestamptz } from "../db/convert";
import type { BloodPressureRow, CgmRow, MealRow } from "../db/types";

const DAY = 86_400_000;
const PAGE = 1000;

/** 기록 시작일(KST). 기록 화면은 이보다 앞선 날짜를 받지 않는다. */
export const LOG_START = "2026-11-13";
export const LOG_START_MSG = "2026년 11월 13일(금)부터 기록할 수 있습니다.";

export interface MealDraft {
  eatenAt: number;
  kind: "meal" | "supplement";
  note: string | null;
  items: { name: string; amount: string | null }[];
  /** 없으면 저장된 태그를 건드리지 않는다. */
  tags?: string[];
  /** 없으면 저장된 북마크를 건드리지 않는다. */
  bookmarked?: boolean;
  /** 먹은 시각이 정확한가. 저장할 때 true이면 시각을 바꾸지 않아도 정확한 시각으로 한다. */
  timePrecise?: boolean;
  /** 수정할 때 원래 저장돼 있던 시각. 시각을 바꿨을 때만 time_precise를 true로 한다. */
  prevEatenAt?: number;
}

export interface DayEntry {
  type: "meal" | "supplement" | "weight" | "bloodPressure";
  id: string;
  time: string;
  text: string;
  meal?: MealDraft;
  weight?: WeightIn;
  bloodPressure?: BloodPressureIn;
}

function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

const byKo = (a: string, b: string) => a.localeCompare(b, "ko");

export async function saveMeal(sb: SupabaseClient, d: MealDraft, id?: string): Promise<string> {
  const items = d.items
    .map((it) => ({ name: normalizeName(it.name), amount: it.amount }))
    .filter((it) => it.name !== "");
  if (items.length === 0) throw new Error("항목이 없습니다");

  const newItems = (mealId: string) =>
    items.map((it, position) => ({ meal_id: mealId, position, name: it.name, amount: it.amount }));

  if (id) {
    // 새 항목을 넣은 뒤에만 옛 항목을 지운다. 중간에 실패해도 식사가 항목 없이 남지 않는다.
    const old = (check(await sb.from("meal_items").select("id").eq("meal_id", id)) ?? []) as { id: string }[];
    // 항목이 있어야 저장되므로 unknown은 항상 해제한다. 시각을 직접 고쳤거나 정확하다고 확인했을 때만 정확한 시각으로 본다.
    const timeChanged = d.prevEatenAt !== undefined && d.prevEatenAt !== d.eatenAt;
    check(await sb.from("meals").update({
      eaten_at: toTimestamptz(d.eatenAt), kind: d.kind, note: d.note, unknown: false,
      ...(d.tags ? { tags: d.tags } : {}),
      ...(d.bookmarked !== undefined ? { bookmarked: d.bookmarked } : {}),
      ...(timeChanged || d.timePrecise ? { time_precise: true } : {}), updated_at: new Date().toISOString(),
    }).eq("id", id));
    check(await sb.from("meal_items").insert(newItems(id)));
    if (old.length > 0) check(await sb.from("meal_items").delete().in("id", old.map((o) => o.id)));
    return id;
  }

  const row = check(await sb.from("meals").insert({
    eaten_at: toTimestamptz(d.eatenAt), kind: d.kind, time_precise: true, unknown: false, note: d.note,
    ...(d.tags ? { tags: d.tags } : {}),
    ...(d.bookmarked !== undefined ? { bookmarked: d.bookmarked } : {}),
  }).select("id").single()) as { id: string };
  const { error } = await sb.from("meal_items").insert(newItems(row.id));
  if (error) {
    await sb.from("meals").delete().eq("id", row.id); // 최선을 다한 정리
    throw new Error(error.message);
  }
  return row.id;
}

export async function deleteMeal(sb: SupabaseClient, id: string): Promise<void> {
  check(await sb.from("meals").delete().eq("id", id));
}

export async function saveWeight(sb: SupabaseClient, w: WeightIn, id?: string): Promise<string> {
  const row = { measured_on: w.date, measured_time: w.time, kg: w.kg, note: w.note ?? null };
  if (id) {
    check(await sb.from("weights").update(row).eq("id", id));
    return id;
  }
  const inserted = check(await sb.from("weights").insert(row).select("id").single()) as { id: string };
  return inserted.id;
}

export async function deleteWeight(sb: SupabaseClient, id: string): Promise<void> {
  check(await sb.from("weights").delete().eq("id", id));
}

export async function saveBloodPressure(sb: SupabaseClient, b: BloodPressureIn, id?: string): Promise<string> {
  const row = {
    measured_on: b.date, measured_time: b.time, systolic: b.systolic, diastolic: b.diastolic, pulse: b.pulse, note: b.note ?? null,
  };
  if (id) {
    check(await sb.from("blood_pressures").update(row).eq("id", id));
    return id;
  }
  const inserted = check(await sb.from("blood_pressures").insert(row).select("id").single()) as { id: string };
  return inserted.id;
}

export async function deleteBloodPressure(sb: SupabaseClient, id: string): Promise<void> {
  check(await sb.from("blood_pressures").delete().eq("id", id));
}

/** 그 날짜(YYYY-MM-DD)에 붙인 태그. 없으면 빈 목록. */
export async function loadDayTags(sb: SupabaseClient, date: string): Promise<string[]> {
  const rows = (check(await sb.from("day_tags").select("tags").eq("date", date)) ?? []) as { tags: string[] }[];
  return rows[0]?.tags ?? [];
}

export async function saveDayTags(sb: SupabaseClient, date: string, tags: string[]): Promise<void> {
  if (tags.length === 0) check(await sb.from("day_tags").delete().eq("date", date));
  else check(await sb.from("day_tags").upsert({ date, tags }, { onConflict: "user_id,date" }));
}

/** 가장 최근에 측정한 체중(kg). 기록이 없으면 null. */
export async function latestWeight(sb: SupabaseClient): Promise<number | null> {
  const rows = (check(await sb.from("weights").select("kg, measured_on, measured_time")
    .order("measured_on", { ascending: false })
    .order("measured_time", { ascending: false, nullsFirst: false })
    .range(0, 0)) ?? []) as { kg: number | string }[];
  return rows.length > 0 ? Number(rows[0].kg) : null;
}

/** 가장 최근에 측정한 혈압과 맥박. 기록이 없으면 null. */
export async function latestBloodPressure(sb: SupabaseClient): Promise<BloodPressureValues | null> {
  const rows = (check(await sb.from("blood_pressures").select("systolic, diastolic, pulse, measured_on, measured_time")
    .order("measured_on", { ascending: false })
    .order("measured_time", { ascending: false, nullsFirst: false })
    .range(0, 0)) ?? []) as BloodPressureValues[];
  return rows[0] ?? null;
}

function hhmm(naive: number): string {
  return new Date(naive).toISOString().slice(11, 16);
}

export async function listDay(sb: SupabaseClient, date: string): Promise<DayEntry[]> {
  const startNaive = Date.parse(`${date}T00:00:00Z`);
  const [meals, weights, pressures] = await Promise.all([
    sb.from("meals").select("id, eaten_at, kind, time_precise, note, tags, bookmarked, meal_items(position, name, amount)")
      .gte("eaten_at", toTimestamptz(startNaive)).lt("eaten_at", toTimestamptz(startNaive + DAY))
      .order("eaten_at").order("position", { referencedTable: "meal_items" }),
    sb.from("weights").select("id, measured_on, measured_time, kg, note").eq("measured_on", date),
    sb.from("blood_pressures").select("id, measured_on, measured_time, systolic, diastolic, pulse, note").eq("measured_on", date),
  ]);
  const out: DayEntry[] = [];
  for (const m of (check(meals) ?? []) as any[]) {
    const items = ((m.meal_items ?? []) as { position: number; name: string; amount: string | null }[])
      .slice().sort((a, b) => a.position - b.position).map(({ name, amount }) => ({ name, amount }));
    const eatenAt = fromTimestamptz(m.eaten_at);
    out.push({
      type: m.kind, id: m.id, time: hhmm(eatenAt),
      text: items.map((it) => (it.amount ? `${it.name} ${it.amount}` : it.name)).join(", "),
      meal: { eatenAt, kind: m.kind, note: m.note, items, tags: m.tags, bookmarked: m.bookmarked, timePrecise: m.time_precise },
    });
  }
  for (const w of (check(weights) ?? []) as any[]) {
    const time = w.measured_time ? String(w.measured_time).slice(0, 5) : null;
    const kg = Number(w.kg);
    out.push({ type: "weight", id: w.id, time: time ?? "", text: `체중 ${kg.toFixed(1)}kg`, weight: { date: w.measured_on, time, kg, note: w.note } });
  }
  for (const b of (check(pressures) ?? []) as BloodPressureRow[]) {
    const time = b.measured_time ? b.measured_time.slice(0, 5) : null;
    out.push({
      type: "bloodPressure", id: b.id, time: time ?? "",
      text: `${b.systolic}/${b.diastolic}mmHg${b.pulse != null ? `, 맥박 ${b.pulse}bpm` : ""}`,
      bloodPressure: { date: b.measured_on, time, systolic: b.systolic, diastolic: b.diastolic, pulse: b.pulse, note: b.note },
    });
  }
  return out.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

/** 그 날짜(YYYY-MM-DD) 식사의 혈당 상승폭. 식사 id로 찾는다. */
export async function loadDayRises(sb: SupabaseClient, date: string): Promise<Record<string, MealRise>> {
  const start = Date.parse(`${date}T00:00:00Z`), end = start + DAY, win = WINDOW_MIN * 60_000;
  // 겹침은 앞뒤 2시간의 식사로, 상승폭은 식전 15분부터 식후 2시간까지의 측정값으로 정한다. 이틀에 걸칠 수 있다.
  const [mealRes, cgmRes, lastRes] = await Promise.all([
    sb.from("meals").select("id, eaten_at, kind, time_precise, unknown, meal_items(name)")
      .gte("eaten_at", toTimestamptz(start - win)).lt("eaten_at", toTimestamptz(end + win)),
    sb.from("cgm_readings").select("t, g, transmitter_id, transmitter_secs")
      .gte("t", toTimestamptz(start - BASELINE_MIN * 60_000)).lt("t", toTimestamptz(end + win)).order("t"),
    sb.from("cgm_readings").select("t").order("t", { ascending: false }).range(0, 0),
  ]);
  const meals = ((check(mealRes) ?? []) as (Pick<MealRow, "id" | "eaten_at" | "kind" | "time_precise" | "unknown"> & { meal_items: { name: string }[] | null })[])
    .map((m) => ({ id: m.id, eatenAt: fromTimestamptz(m.eaten_at), kind: m.kind, timePrecise: m.time_precise, unknown: m.unknown, items: m.meal_items ?? [] }));
  const { flagged } = splitSensors(((check(cgmRes) ?? []) as CgmRow[]).map(rowToReading));
  const [last] = (check(lastRes) ?? []) as { t: string }[];
  const today = new Set(meals.filter((m) => m.eatenAt >= start && m.eatenAt < end).map((m) => m.id));
  return Object.fromEntries(mealRises(meals, flagged, last ? fromTimestamptz(last.t) : -Infinity)
    .filter((r) => today.has(r.mealId)).map((r) => [r.mealId, r]));
}

/** 앞부분 일치 먼저, 그다음 부분 일치. 각각 가나다순. */
export function suggestNames(all: string[], q: string, limit = 8): string[] {
  const needle = normalizeName(q).toLowerCase();
  if (needle === "") return [];
  const starts: string[] = [], contains: string[] = [];
  for (const n of all) {
    const l = n.toLowerCase();
    if (l.startsWith(needle)) starts.push(n);
    else if (l.includes(needle)) contains.push(n);
  }
  return [...starts.sort(byKo), ...contains.sort(byKo)].slice(0, limit);
}

/** 최근 30일 안의 항목을 횟수 내림차순(동점은 최근 것 먼저)으로. amount는 그 이름의 가장 최근 양. */
export function frequentItems(
  items: { name: string; amount: string | null; eatenAt: number }[], now: number, limit = 8,
): { name: string; amount: string | null }[] {
  const acc = new Map<string, { count: number; last: number; amount: string | null }>();
  for (const it of items) {
    if (it.eatenAt < now - 30 * DAY) continue;
    const a = acc.get(it.name);
    if (!a) acc.set(it.name, { count: 1, last: it.eatenAt, amount: it.amount });
    else {
      a.count++;
      if (it.eatenAt > a.last) { a.last = it.eatenAt; a.amount = it.amount; }
    }
  }
  return [...acc.entries()]
    .sort((x, y) => y[1].count - x[1].count || y[1].last - x[1].last)
    .slice(0, limit)
    .map(([name, a]) => ({ name, amount: a.amount }));
}

/** 끝까지 1000행씩 나눠 읽는다. */
export async function paged<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = (check(await page(from, from + PAGE - 1)) ?? []) as T[];
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}

/** 지금까지 기록한 음식과 약·영양제 이름. 가나다순. */
export async function loadItemNames(sb: SupabaseClient): Promise<string[]> {
  const rows = await paged<{ name: string }>((a, b) => sb.from("meal_items").select("name").order("id").range(a, b));
  return [...new Set(rows.map((r) => r.name))].sort(byKo);
}

export async function loadItemHistory(sb: SupabaseClient, nowNaive: number): Promise<{
  names: string[];
  recent: { name: string; amount: string | null; eatenAt: number; kind: "meal" | "supplement" }[];
}> {
  const names = await loadItemNames(sb);

  const since = toTimestamptz(nowNaive - 30 * DAY);
  const mealRows = await paged<{ eaten_at: string; kind: "meal" | "supplement"; meal_items: { name: string; amount: string | null }[] | null }>(
    (a, b) => sb.from("meals").select("id, eaten_at, kind, meal_items(name, amount)").gte("eaten_at", since).order("eaten_at").order("id").range(a, b));
  const recent = mealRows.flatMap((m) =>
    (m.meal_items ?? []).map((it) => ({ name: it.name, amount: it.amount, eatenAt: fromTimestamptz(m.eaten_at), kind: m.kind })));
  return { names, recent };
}
