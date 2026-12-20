import type { MealIn, MealMarker, WeightIn } from "./types";

export type { MealMarker };

/** 날짜마다 가장 이른 시각의 체중. time이 null이면 가장 이른 것으로 본다. */
export function weightByDate(ws: WeightIn[]): Record<string, number> {
  const best: Record<string, WeightIn> = {};
  for (const w of ws) {
    const cur = best[w.date];
    if (!cur || (w.time ?? "") < (cur.time ?? "")) best[w.date] = w;
  }
  const out: Record<string, number> = {};
  for (const d in best) out[d] = best[d].kg;
  return out;
}

/** 혈당 차트에 그릴 식사 표시. kind가 meal인 것만, from ≤ t ≤ to. */
export function mealMarkers(meals: MealIn[], from: string, to: string): MealMarker[] {
  return meals
    .filter(m => m.kind === "meal")
    .map(m => ({
      t: new Date(m.eatenAt).toISOString().slice(0, 16),
      label: m.items.map(i => i.name).join(", "),
      precise: m.timePrecise,
      bookmarked: m.bookmarked,
      note: m.note,
    }))
    .filter(m => m.t >= from && m.t <= to)
    .sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
}
