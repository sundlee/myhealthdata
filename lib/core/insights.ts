import { md, type Flagged, type Sensor } from "./process.ts";
import type { MealIn } from "./types";

export const HIGH_RISE = 30;
export const BASELINE_MIN = 15;
export const WINDOW_MIN = 120;
export const MIN_POINTS = 19;
/** CGM 측정 간격(분) */
const CGM_STEP_MIN = 5;

const MIN = 60000;

export type ExcludeReason = "imprecise" | "unknown" | "noBaseline" | "warmup" | "sparse" | "overlap";
export type MealRise = { mealId: string; status: "ok" | "pending" | ExcludeReason; rise: number | null };
export type FoodRank = { name: string; avgRise: number; count: number };
export type RankResult = {
  high: FoodRank[];
  low: FoodRank[];
  used: number;
  excluded: Record<ExcludeReason, number>;
  pending: number;
};

export function normalizeName(s: string): string {
  return s.trim().replace(/\s+/g, " ");
}

/** rows[i].t >= t 인 첫 인덱스 */
function lowerBound(rows: Flagged[], t: number): number {
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].t < t) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** rows[i].t > t 인 첫 인덱스 */
function upperBound(rows: Flagged[], t: number): number {
  let lo = 0, hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].t <= t) lo = mid + 1; else hi = mid;
  }
  return lo;
}

function riseFor(m: MealIn, meals: MealIn[], rows: Flagged[]): MealRise {
  const res = (status: MealRise["status"], rise: number | null = null): MealRise => ({ mealId: m.id, status, rise });
  if (!m.timePrecise) return res("imprecise");
  if (m.unknown) return res("unknown");
  const e = m.eatenAt;
  if (rows.length === 0 || e > rows[rows.length - 1].t) return res("pending");

  const bStart = lowerBound(rows, e - BASELINE_MIN * MIN);
  const bEnd = upperBound(rows, e); // 기준 구간 [bStart, bEnd)
  if (bStart >= bEnd) return res("noBaseline");
  const base = rows[bEnd - 1].g;

  const end = e + WINDOW_MIN * MIN;
  const wEnd = upperBound(rows, end);
  for (let i = bStart; i < wEnd; i++) if (rows[i].excluded) return res("warmup");

  // 앞뒤 2시간 안에 다른 식사가 있으면 두 식사의 영향을 나눌 수 없다. 같은 시각의 기록은 한 번에 먹은 것으로 본다.
  const overlap = meals.some((o) => o !== m && o.kind === "meal" && o.eatenAt !== e && Math.abs(o.eatenAt - e) <= WINDOW_MIN * MIN);
  // 식후 2시간이 끝나기 전에 CGM 기록이 끝났다. 다음 파일을 올리면 계산할 수 있다.
  if (rows[rows.length - 1].t + CGM_STEP_MIN * MIN < end) return res(overlap ? "overlap" : "pending");

  const pStart = bEnd; // (e, end]
  if (wEnd - pStart < MIN_POINTS) return res("sparse");
  if (overlap) return res("overlap");

  let max = -Infinity;
  for (let i = pStart; i < wEnd; i++) if (rows[i].g > max) max = rows[i].g;
  return res("ok", max - base);
}

export function mealRises(meals: MealIn[], rows: Flagged[]): MealRise[] {
  return meals.filter((m) => m.kind === "meal").map((m) => riseFor(m, meals, rows));
}

export function rankFoods(meals: MealIn[], rises: MealRise[]): RankResult {
  const byId = new Map(meals.map((m) => [m.id, m]));
  const excluded: Record<ExcludeReason, number> = { imprecise: 0, unknown: 0, noBaseline: 0, warmup: 0, sparse: 0, overlap: 0 };
  let pending = 0, used = 0;
  const acc = new Map<string, { sum: number; count: number }>();

  for (const r of rises) {
    if (r.status === "pending") { pending++; continue; }
    if (r.status !== "ok") { excluded[r.status]++; continue; }
    const m = byId.get(r.mealId);
    if (!m || r.rise === null) continue;
    used++;
    const names = new Set(m.items.map((it) => normalizeName(it.name)).filter((n) => n !== ""));
    for (const n of names) {
      const a = acc.get(n) ?? { sum: 0, count: 0 };
      a.sum += r.rise;
      a.count++;
      acc.set(n, a);
    }
  }

  const foods: FoodRank[] = [...acc].map(([name, a]) => ({ name, avgRise: Math.round(a.sum / a.count), count: a.count }));
  const tie = (a: FoodRank, b: FoodRank) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const high = foods.filter((f) => f.avgRise >= HIGH_RISE).sort((a, b) => b.avgRise - a.avgRise || tie(a, b));
  const low = foods.filter((f) => f.avgRise < HIGH_RISE).sort((a, b) => a.avgRise - b.avgRise || tie(a, b));
  return { high, low, used, excluded, pending };
}

export type PeriodOption = { key: string; label: string; from: number; to: number };

/** 기간 선택지: 최근 90일 + 센서별(통계에 포함된 값이 없는 센서는 뺀다) */
export function periodOptions(sensors: Sensor[], rows: Flagged[]): PeriodOption[] {
  const out: PeriodOption[] = [
    { key: "all", label: "최근 90일", from: rows.length ? rows[0].t : 0, to: rows.length ? rows[rows.length - 1].t : 0 },
  ];
  for (const s of sensors) {
    if (!rows.some((r) => r.sensor === s.no && !r.excluded)) continue;
    out.push({ key: `s${s.no}`, label: `센서 ${s.no} · ${md(s.start)} ~ ${md(s.end)}`, from: s.start, to: s.end });
  }
  return out;
}

/** 양수만 "+"를 붙인다: 12 -> "+12", 0 -> "0", -5 -> "-5" */
export function formatRise(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}
