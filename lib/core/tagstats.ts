import type { FoodRank, MealRise } from "./insights.ts";

export type MealTagStats = { tags: FoodRank[]; all: { avgRise: number; count: number } | null };
/** diff: 이 태그가 없는 날의 평균 혈당과의 차이(mg/dL). 비교할 날이 없으면 null이다. */
export type DayTagStat = { name: string; count: number; mean: number; tir: number; diff: number | null };
type Day = { date: string; n: number; mean: number; tir: number };

/** 하루 측정 횟수(5분 간격 288회)의 70%보다 적은 날은 하루를 대표하지 못한다. */
const MIN_DAY_POINTS = 288 * 0.7;

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** 태그별로 값을 모은다. 대소문자만 다른 태그는 하나로 보고, 처음 나온 표기를 쓴다. */
function group<T>(entries: { tags: string[]; value: T }[]): { name: string; values: T[] }[] {
  const out = new Map<string, { name: string; values: T[] }>();
  for (const { tags, value } of entries) {
    const seen = new Set<string>();
    for (const name of tags) {
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const g = out.get(key) ?? { name, values: [] };
      g.values.push(value);
      out.set(key, g);
    }
  }
  return [...out.values()];
}

/** 한 번뿐인 태그는 우연의 영향이 크므로 뒤에 둔다. 그다음은 값이 큰 순서다. */
const order = <T extends { name: string; count: number }>(value: (x: T) => number) => (a: T, b: T) =>
  Number(a.count === 1) - Number(b.count === 1) || value(b) - value(a) || b.count - a.count || (a.name < b.name ? -1 : 1);

/** 식사 태그별 평균 상승폭. 상승폭을 계산한 식사만 쓴다. */
export function mealTagStats(meals: { id: string; tags?: string[] }[], rises: MealRise[]): MealTagStats {
  const tagsById = new Map(meals.map((m) => [m.id, m.tags ?? []]));
  const ok = rises.flatMap((r) => (r.status === "ok" && r.rise !== null ? [{ tags: tagsById.get(r.mealId) ?? [], value: r.rise }] : []));
  return {
    tags: group(ok).map((g) => ({ name: g.name, avgRise: Math.round(avg(g.values)), count: g.values.length, together: [] }))
      .sort(order((t) => t.avgRise)),
    all: ok.length ? { avgRise: Math.round(avg(ok.map((x) => x.value))), count: ok.length } : null,
  };
}

/** 날짜 태그별 하루 평균 혈당과, 그 태그가 없는 날과의 차이 */
export function dayTagStats(dayTags: Record<string, string[]>, daily: Day[]): DayTagStat[] {
  const days = daily.filter((d) => d.n >= MIN_DAY_POINTS);
  return group(days.map((d) => ({ tags: dayTags[d.date] ?? [], value: d }))).map(({ name, values }) => {
    const mean = avg(values.map((d) => d.mean));
    const others = days.filter((d) => !values.includes(d));
    return {
      name, count: values.length, mean: Math.round(mean), tir: Math.round(avg(values.map((d) => d.tir))),
      diff: others.length ? Math.round(mean - avg(others.map((d) => d.mean))) : null,
    };
  }).sort(order((t) => t.mean));
}
