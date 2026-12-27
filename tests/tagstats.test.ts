import { expect, test } from "vitest";
import type { MealRise } from "../lib/core/insights";
import { dayTagStats, mealTagStats } from "../lib/core/tagstats";

const meal = (id: string, ...tags: string[]) => ({ id, tags });
const ok = (mealId: string, rise: number): MealRise => ({ mealId, status: "ok", rise });

test("식사 태그: 계산한 식사만으로 태그별 평균과 전체 평균을 구한다", () => {
  const r = mealTagStats(
    [meal("a", "외식"), meal("b", "외식", "야식"), meal("c"), meal("d", "외식")],
    [ok("a", 60), ok("b", 81), ok("c", 10), { mealId: "d", status: "overlap", rise: null }]);
  expect(r).toEqual({
    tags: [{ name: "외식", avgRise: 71, count: 2, together: [] }, { name: "야식", avgRise: 81, count: 1, together: [] }],
    all: { avgRise: 50, count: 3 },
  });
});

test("식사 태그: 대소문자만 다른 태그는 하나로 센다", () => {
  expect(mealTagStats([meal("a", "KFC"), meal("b", "kfc")], [ok("a", 10), ok("b", 20)]).tags).toEqual([{ name: "KFC", avgRise: 15, count: 2, together: [] }]);
});

test("식사 태그: 계산한 식사가 없으면 비어 있다", () => {
  expect(mealTagStats([meal("a", "외식")], [])).toEqual({ tags: [], all: null });
});

const day = (date: string, mean: number, tir: number, n = 288) => ({ date, mean, tir, n });

test("날짜 태그: 태그를 붙인 날과 나머지 날의 평균 혈당을 비교한다", () => {
  const days = [day("2026-12-01", 130, 90), day("2026-12-02", 141, 81), day("2026-12-03", 120, 100), day("2026-12-04", 110, 100)];
  expect(dayTagStats({ "2026-12-01": ["여행"], "2026-12-02": ["여행", "음주"], "2026-12-09": ["여행"] }, days)).toEqual([
    { name: "여행", count: 2, mean: 136, tir: 86, diff: 21 },
    { name: "음주", count: 1, mean: 141, tir: 81, diff: 21 },
  ]);
});

test("날짜 태그: 측정값이 하루의 70%보다 적은 날은 뺀다", () => {
  expect(dayTagStats({ "2026-12-01": ["여행"] }, [day("2026-12-01", 130, 90, 199), day("2026-12-02", 100, 100)])).toEqual([]);
});

test("날짜 태그: 비교할 날이 없으면 차이는 null", () => {
  expect(dayTagStats({ "2026-12-01": ["여행"] }, [day("2026-12-01", 130, 90)])[0].diff).toBeNull();
});
