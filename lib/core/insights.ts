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
/** together: 같은 식사에 함께 먹은 음식. 자주 함께 먹은 순서로 최대 3개다. */
export type FoodRank = { name: string; avgRise: number; count: number; together: string[] };
export type RankResult = {
  high: FoodRank[];
  low: FoodRank[];
  used: number;
  excluded: Record<ExcludeReason, number>;
  pending: number;
};

export const EXCLUDE_LABELS: Record<ExcludeReason, string> = {
  imprecise: "시각 부정확", noBaseline: "기준값 없음", warmup: "센서 교체 직후",
  sparse: "혈당 값 부족", overlap: "2시간 안 다른 식사", unknown: "내용 불명",
};

/** 식사 한 번의 상승폭 문구. 계산하지 않았으면 이유를 쓴다. */
export function riseText(r: MealRise): string {
  if (r.status === "ok") return `식후 2시간 ${formatRise(r.rise ?? 0)} mg/dL`;
  if (r.status === "pending") return "혈당 데이터 대기 중";
  return `상승폭 계산 안 함: ${EXCLUDE_LABELS[r.status]}`;
}

export function normalizeName(s: string): string {
  return s.trim().replace(/\s+/g, " ");
}

/** 설탕과 우유가 없는 음료. 확실한 것만 적는다. 라떼, 과일차, 이름이 "커피"뿐인 것은 넣지 않는다. G7 커피는 블랙을 마신다. */
const PLAIN_DRINK = /^(물|생수|아메리카노|G7커피|(녹|홍|보리|둥글레|메밀|우엉|옥수수|자스민|현미|현미녹|우롱|보이|루이보스|히비스커스|캐모마일|페퍼민트|애플민트|민트|허브|얼그레이)(차|티)|얼그레이|캐모마일|페퍼민트|루이보스)$/i;
const DRINK_WORDS = /따뜻한|뜨거운|차가운|시원한|아이스|디카페인|핫/g;

/** 설탕과 우유가 없는 차, 아메리카노, 물인지 이름으로 판단한다. "카페 이름 - 음료"와 "(크기)"도 알아본다. */
export function isPlainDrink(name: string): boolean {
  const drink = name.normalize("NFC").replace(/\([^)]*\)/g, "").split(" - ").at(-1)!;
  return PLAIN_DRINK.test(drink.replace(DRINK_WORDS, "").replace(/\s+/g, ""));
}

/** 혈당에 영향이 거의 없는 음료만 마신 기록. 내용을 모르면 아니다. */
const drinksOnly = (m: MealTime) => !m.unknown && !!m.items?.length && m.items.every((it) => isPlainDrink(it.name));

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

type MealTime = Pick<MealIn, "id" | "eatenAt" | "kind" | "timePrecise" | "unknown"> & { items?: { name: string }[] };

function riseFor(m: MealTime, meals: MealTime[], rows: Flagged[], lastT: number): MealRise {
  const res = (status: MealRise["status"], rise: number | null = null): MealRise => ({ mealId: m.id, status, rise });
  if (!m.timePrecise) return res("imprecise");
  if (m.unknown) return res("unknown");
  const e = m.eatenAt;
  if (e > lastT) return res("pending");

  const bStart = lowerBound(rows, e - BASELINE_MIN * MIN);
  const bEnd = upperBound(rows, e); // 기준 구간 [bStart, bEnd)
  if (bStart >= bEnd) return res("noBaseline");
  const base = rows[bEnd - 1].g;

  const end = e + WINDOW_MIN * MIN;
  const wEnd = upperBound(rows, end);
  for (let i = bStart; i < wEnd; i++) if (rows[i].excluded) return res("warmup");

  // 앞뒤 2시간 안에 다른 식사가 있으면 두 식사의 영향을 나눌 수 없다. 같은 시각의 기록은 한 번에 먹은 것으로 본다.
  // 차나 아메리카노만 마신 기록은 다른 식사의 계산을 막지 않는다.
  const overlap = meals.some((o) => o !== m && o.kind === "meal" && o.eatenAt !== e && !drinksOnly(o) && Math.abs(o.eatenAt - e) <= WINDOW_MIN * MIN);
  // 식후 2시간이 끝나기 전에 CGM 기록이 끝났다. 다음 파일을 올리면 계산할 수 있다.
  if (lastT + CGM_STEP_MIN * MIN < end) return res(overlap ? "overlap" : "pending");

  const pStart = bEnd; // (e, end]
  if (wEnd - pStart < MIN_POINTS) return res("sparse");
  if (overlap) return res("overlap");

  let max = -Infinity;
  for (let i = pStart; i < wEnd; i++) if (rows[i].g > max) max = rows[i].g;
  return res("ok", max - base);
}

/** lastT는 가장 최근 CGM 시각이다. rows가 전체 기록의 일부일 때만 따로 넘긴다. */
export function mealRises(meals: MealTime[], rows: Flagged[], lastT = rows.length ? rows[rows.length - 1].t : -Infinity): MealRise[] {
  return meals.filter((m) => m.kind === "meal").map((m) => riseFor(m, meals, rows, lastT));
}

export function rankFoods(meals: MealIn[], rises: MealRise[]): RankResult {
  const byId = new Map(meals.map((m) => [m.id, m]));
  const excluded: Record<ExcludeReason, number> = { imprecise: 0, unknown: 0, noBaseline: 0, warmup: 0, sparse: 0, overlap: 0 };
  let pending = 0, used = 0;
  const acc = new Map<string, { sum: number; count: number; with: Map<string, number> }>();

  for (const r of rises) {
    if (r.status === "pending") { pending++; continue; }
    if (r.status !== "ok") { excluded[r.status]++; continue; }
    const m = byId.get(r.mealId);
    if (!m || r.rise === null) continue;
    used++;
    const names = new Set(m.items.map((it) => normalizeName(it.name)).filter((n) => n !== ""));
    for (const n of names) {
      const a = acc.get(n) ?? { sum: 0, count: 0, with: new Map<string, number>() };
      a.sum += r.rise;
      a.count++;
      for (const o of names) if (o !== n) a.with.set(o, (a.with.get(o) ?? 0) + 1);
      acc.set(n, a);
    }
  }

  const foods: FoodRank[] = [...acc].map(([name, a]) => ({ name, avgRise: Math.round(a.sum / a.count), count: a.count,
    together: [...a.with].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 3).map(([n]) => n),
  }));
  // 한 번만 먹은 음식은 우연의 영향이 크므로 뒤에 둔다.
  const once = (a: FoodRank, b: FoodRank) => Number(a.count === 1) - Number(b.count === 1);
  const tie = (a: FoodRank, b: FoodRank) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const high = foods.filter((f) => f.avgRise >= HIGH_RISE).sort((a, b) => once(a, b) || b.avgRise - a.avgRise || tie(a, b));
  const low = foods.filter((f) => f.avgRise < HIGH_RISE).sort((a, b) => once(a, b) || a.avgRise - b.avgRise || tie(a, b));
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
