import { describe, expect, test } from "vitest";
import { bmiByDay, mealMarkers, weightByDate, runSpans, sleepSpans } from "../lib/core/overlay";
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

describe("BMI (키 190cm)", () => {
  test("체중이 없는 날은 가장 최근의 앞선 체중을 쓴다", () => {
    const r = bmiByDay({ "2026-12-01": 90.25, "2026-12-04": 86.64 }, "2026-12-01", "2026-12-05");
    expect(r.map(d => [d.date, +d.bmi.toFixed(2), d.weighedOn])).toEqual([
      ["2026-12-01", 25, "2026-12-01"], ["2026-12-02", 25, "2026-12-01"], ["2026-12-03", 25, "2026-12-01"],
      ["2026-12-04", 24, "2026-12-04"], ["2026-12-05", 24, "2026-12-04"],
    ]);
  });
  test("구간이 시작하기 전의 체중도 이어 쓴다", () => {
    expect(bmiByDay({ "2026-11-20": 90.25 }, "2026-12-01", "2026-12-01")).toEqual([{ date: "2026-12-01", kg: 90.25, bmi: 25, weighedOn: "2026-11-20" }]);
  });
  test("첫 체중보다 앞선 날은 넣지 않고, 나중 체중을 거꾸로 쓰지 않는다", () => {
    expect(bmiByDay({ "2026-12-03": 90.25 }, "2026-12-01", "2026-12-03").map(d => d.date)).toEqual(["2026-12-03"]);
    expect(bmiByDay({}, "2026-12-01", "2026-12-03")).toEqual([]);
  });
});

test("runSpans: 날짜와 분을 시각으로 바꾸고, 시작이나 종료가 없는 날은 뺀다", () => {
  expect(runSpans(null)).toEqual([]);
  expect(runSpans({ exportDay: "2026-11-03", series: {
    runStart: [["2026-11-02", 1410], ["2026-11-03", 1049], ["2026-11-04", 60]],
    runEnd: [["2026-11-02", 1460], ["2026-11-03", 1103]],
  } })).toEqual([
    { from: "2026-11-02T23:30", to: "2026-11-03T00:20" },
    { from: "2026-11-03T17:29", to: "2026-11-03T18:23" },
  ]);
});

test("sleepSpans: 전날 밤에 잠든 시각은 전날로 바꾼다", () => {
  expect(sleepSpans({ exportDay: null, series: { sleepStart: [["2026-11-02", -98]], sleepEnd: [["2026-11-02", 304]] } }))
    .toEqual([{ from: "2026-11-01T22:22", to: "2026-11-02T05:04" }]);
  expect(sleepSpans({ exportDay: null, series: { sleep: [["2026-11-02", 300]] } })).toEqual([]);
});
