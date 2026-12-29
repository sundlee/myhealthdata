import { riseText, type MealRise } from "./insights";
import type { HealthData } from "./process";
import type { MealIn, MealMarker, TimeSpan, WeightIn } from "./types";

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

/** BMI 계산에 쓰는 키(cm) */
export const HEIGHT_CM = 190;

export interface BmiDay { date: string; kg: number; bmi: number; /** 이 체중을 잰 날짜 */ weighedOn: string }

/** from~to(YYYY-MM-DD)의 날짜별 BMI. 체중이 없는 날은 가장 최근의 앞선 체중을 쓴다. 앞선 체중도 없으면 뺀다. */
export function bmiByDay(weights: Record<string, number>, from: string, to: string): BmiDay[] {
  const days = Object.keys(weights).sort();
  const out: BmiDay[] = [];
  let next = 0, weighedOn: string | null = null;
  for (let t = Date.parse(from + "T00:00:00Z"); t <= Date.parse(to + "T00:00:00Z"); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    while (next < days.length && days[next] <= date) weighedOn = days[next++];
    if (weighedOn === null) continue;
    const kg = weights[weighedOn];
    out.push({ date, kg, bmi: kg / (HEIGHT_CM / 100) ** 2, weighedOn });
  }
  return out;
}

/** 혈당 차트에 그릴 식사 표시. kind가 meal인 것만, from ≤ t ≤ to. */
export function mealMarkers(meals: MealIn[], from: string, to: string, rises: MealRise[] = []): MealMarker[] {
  const text = new Map(rises.map(r => [r.mealId, riseText(r)]));
  return meals
    .filter(m => m.kind === "meal")
    .map(m => ({
      t: new Date(m.eatenAt).toISOString().slice(0, 16),
      label: m.items.map(i => i.name).join(", "),
      precise: m.timePrecise,
      bookmarked: m.bookmarked,
      note: m.note,
      rise: text.get(m.id),
    }))
    .filter(m => m.t >= from && m.t <= to)
    .sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
}

/** 날짜별로 저장한 시작과 종료(그날 0시부터 센 분)를 구간으로 바꾼다. 내보낸 날의 것도 이미 끝났으므로 넣는다. */
function spans(health: HealthData | null, start: string, end: string): TimeSpan[] {
  const ends = new Map(health?.series[end] ?? []);
  const at = (day: string, min: number) => new Date(Date.parse(day) + min * 60_000).toISOString().slice(0, 16);
  return (health?.series[start] ?? []).flatMap(([day, from]) => {
    const to = ends.get(day);
    return to == null ? [] : [{ from: at(day, from), to: at(day, to) }];
  });
}

export const runSpans = (health: HealthData | null) => spans(health, "runStart", "runEnd");
export const sleepSpans = (health: HealthData | null) => spans(health, "sleepStart", "sleepEnd");
