import { describe, expect, test } from "vitest";
import { mealMarkers, weightByDate } from "../lib/core/overlay";
import type { MealIn } from "../lib/core/types";

const meal = (t: string, kind: MealIn["kind"], names: string[]): MealIn => ({
  id: t + kind, eatenAt: new Date(t + ":00Z").getTime(), kind, timePrecise: true, unknown: false, note: null, bookmarked: false,
  items: names.map(name => ({ name, amount: null })),
});

describe("overlay", () => {
  test("하루에 체중이 여러 개면 가장 이른 값", () => {
    expect(weightByDate([{ date: "2026-12-09", time: "21:00", kg: 88.4 }, { date: "2026-12-09", time: "07:10", kg: 88.0 }])).toEqual({ "2026-12-09": 88.0 });
  });
  test("시각 없는 지난 기록이 가장 이르다", () => {
    expect(weightByDate([{ date: "2026-12-03", time: "06:00", kg: 89.9 }, { date: "2026-12-03", time: null, kg: 89.4 }])).toEqual({ "2026-12-03": 89.4 });
  });
  test("식사 표시는 meal만, 기간 안만", () => {
    const ms = mealMarkers([
      meal("2026-12-04T11:30", "meal", ["샐러드", "아메리카노"]),
      meal("2026-12-04T12:00", "supplement", ["고지혈증약"]),
      meal("2026-12-20T09:00", "meal", ["두유"]),
    ], "2026-12-01T00:00", "2026-12-13T23:59");
    expect(ms).toEqual([{ t: "2026-12-04T11:30", label: "샐러드, 아메리카노", precise: true, bookmarked: false, note: null }]);
  });
  test("북마크 여부를 표시에 넘긴다", () => {
    const m = { ...meal("2026-12-04T11:30", "meal", ["두유"]), bookmarked: true };
    expect(mealMarkers([m], "2026-12-04T00:00", "2026-12-04T23:59")[0].bookmarked).toBe(true);
  });
  test("23:50 식사는 그날 표시", () => {
    const ms = mealMarkers([meal("2026-12-04T23:50", "meal", ["야식"])], "2026-12-04T00:00", "2026-12-04T23:59");
    expect(ms).toEqual([{ t: "2026-12-04T23:50", label: "야식", precise: true, bookmarked: false, note: null }]);
  });
});
