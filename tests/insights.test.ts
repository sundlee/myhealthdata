import { describe, expect, test } from "vitest";
import type { Flagged } from "../lib/core/process";
import type { MealIn } from "../lib/core/types";
import { isPlainDrink, mealRises, rankFoods, normalizeName, riseText, type MealRise } from "../lib/core/insights";

const ms = (s: string) => Date.parse(s + ":00Z");
const MIN = 60000;

function rowsFrom(start: string, values: number[]): Flagged[] {
  const t0 = ms(start);
  return values.map((g, i) => ({ t: t0 + i * 5 * MIN, g, excluded: false, sensor: 1 }));
}

// 11:00~14:00 37개. 12:00 = 100, 12:50 = 180이 최고, 나머지 ≤ 170
function curve(): Flagged[] {
  const v: number[] = Array.from({ length: 37 }, (_, i) => (i <= 12 ? 100 : 120));
  v[22] = 180;
  return rowsFrom("2026-12-04T11:00", v);
}

function meal(id: string, at: string, names: string[], over: Partial<MealIn> = {}): MealIn {
  return {
    id, eatenAt: ms(at), kind: "meal", timePrecise: true, unknown: false, note: null, bookmarked: false,
    items: names.map((name) => ({ name, amount: null })), ...over,
  };
}

describe("mealRises", () => {
  const rows = curve();

  test("기준값과 최고값으로 상승폭", () => {
    expect(mealRises([meal("m1", "2026-12-04T12:00", ["피자"])], rows)).toEqual([{ mealId: "m1", status: "ok", rise: 80 }]);
  });

  test("기준값은 15분 안에서 가장 가까운 값", () => {
    const r = mealRises([meal("m1", "2026-12-04T12:03", ["피자"])], rows);
    expect(r).toEqual([{ mealId: "m1", status: "ok", rise: 80 }]);
    // 12:00 값(100)을 기준으로 삼았는지 확인: 11:55 값을 바꿔도 결과가 같아야 한다
    const alt = rows.map((x) => (x.t === ms("2026-12-04T11:55") ? { ...x, g: 50 } : x));
    expect(mealRises([meal("m1", "2026-12-04T12:03", ["피자"])], alt)[0].rise).toBe(80);
  });

  test("15분 안에 값이 없으면 noBaseline", () => {
    expect(mealRises([meal("m1", "2026-12-04T10:50", ["피자"])], rows)).toEqual([{ mealId: "m1", status: "noBaseline", rise: null }]);
  });

  test("2시간 안 다른 식사 → overlap, 약은 무시", () => {
    const two = mealRises([meal("m1", "2026-12-04T12:00", ["피자"]), meal("m2", "2026-12-04T13:00", ["밥"])], rows);
    expect(two[0]).toEqual({ mealId: "m1", status: "overlap", rise: null });
    const withSupp = mealRises(
      [meal("m1", "2026-12-04T12:00", ["피자"]), meal("s1", "2026-12-04T13:00", ["비타민"], { kind: "supplement" })],
      rows,
    );
    expect(withSupp).toEqual([{ mealId: "m1", status: "ok", rise: 80 }]);
  });

  test("구간 값 18개 → sparse", () => {
    const drop = new Set([14, 15, 16, 17, 18, 19].map((i) => ms("2026-12-04T11:00") + i * 5 * MIN));
    const sparse = rows.filter((x) => !drop.has(x.t));
    expect(mealRises([meal("m1", "2026-12-04T12:00", ["피자"])], sparse)).toEqual([{ mealId: "m1", status: "sparse", rise: null }]);
  });

  test("구간 값 19개는 ok", () => {
    const drop = new Set([14, 15, 16, 17, 18].map((i) => ms("2026-12-04T11:00") + i * 5 * MIN));
    const nineteen = rows.filter((x) => !drop.has(x.t));
    expect(mealRises([meal("m1", "2026-12-04T12:00", ["피자"])], nineteen)).toEqual([{ mealId: "m1", status: "ok", rise: 80 }]);
  });

  test("센서 교체 직후 값이 있으면 warmup", () => {
    const w = rows.map((x) => (x.t === ms("2026-12-04T12:30") ? { ...x, excluded: true } : x));
    expect(mealRises([meal("m1", "2026-12-04T12:00", ["피자"])], w)).toEqual([{ mealId: "m1", status: "warmup", rise: null }]);
  });

  test("마지막 CGM 이후 식사 → pending", () => {
    expect(mealRises([meal("m1", "2026-12-04T15:00", ["피자"])], rows)).toEqual([{ mealId: "m1", status: "pending", rise: null }]);
  });

  test("직전 2시간 안에 다른 식사가 있으면 뒤 식사도 overlap", () => {
    const long = rowsFrom("2026-12-04T11:00", Array.from({ length: 61 }, () => 100)); // 11:00~16:00
    const status = (second: string) =>
      mealRises([meal("m1", "2026-12-04T12:00", ["피자"]), meal("m2", second, ["밥"])], long)[1].status;
    expect(status("2026-12-04T13:00")).toBe("overlap");
    expect(status("2026-12-04T14:01")).toBe("ok");
  });

  test("식후 2시간이 끝나기 전에 CGM이 끝나면 pending", () => {
    const status = (at: string) => mealRises([meal("m1", at, ["피자"])], rows)[0].status;
    expect(status("2026-12-04T13:30")).toBe("pending");
    expect(status("2026-12-04T12:20")).toBe("pending"); // 값이 19개 이상이어도 아직 끝나지 않았다
  });

  test("CGM이 끝나지 않았어도 다른 식사와 겹치면 overlap", () => {
    const r = mealRises([meal("m1", "2026-12-04T13:00", ["피자"]), meal("m2", "2026-12-04T13:30", ["밥"])], rows);
    expect(r.map((x) => x.status)).toEqual(["overlap", "overlap"]);
  });

  test("시각 부정확 → imprecise", () => {
    expect(mealRises([meal("m1", "2026-12-04T12:00", ["피자"], { timePrecise: false })], rows)).toEqual([
      { mealId: "m1", status: "imprecise", rise: null },
    ]);
  });

  test("먹은 것 모름 → unknown, 시각 부정확이 우선", () => {
    const r = mealRises(
      [meal("a", "2026-12-04T12:00", [], { unknown: true }), meal("b", "2026-12-04T12:00", [], { unknown: true, timePrecise: false })],
      rows,
    );
    expect(r.map((x) => x.status)).toEqual(["unknown", "imprecise"]);
  });
});

describe("rankFoods", () => {
  test("공백 정리", () => {
    expect(normalizeName("  두유   라떼 ")).toBe("두유 라떼");
  });

  test("순위: 공백 차이는 같은 음식, 30 기준으로 나눔", () => {
    const meals = [meal("a", "2026-12-04T08:00", ["두유 ", "피자"]), meal("b", "2026-12-04T18:00", ["두유", "오이"])];
    const rises: MealRise[] = [{ mealId: "a", status: "ok", rise: 80 }, { mealId: "b", status: "ok", rise: 10 }];
    expect(rankFoods(meals, rises)).toMatchObject({
      high: [{ name: "두유", avgRise: 45, count: 2 }, { name: "피자", avgRise: 80, count: 1 }],
      low: [{ name: "오이", avgRise: 10, count: 1 }],
      used: 2, pending: 0,
    });
  });

  test("한 식사에 같은 이름 두 번이면 한 번만 센다", () => {
    const meals = [meal("a", "2026-12-04T08:00", ["밥", "밥 "])];
    const res = rankFoods(meals, [{ mealId: "a", status: "ok", rise: 40 }]);
    expect(res.high).toEqual([{ name: "밥", avgRise: 40, count: 1, together: [] }]);
  });

  test("동점은 count 내림차순, 이름 오름차순", () => {
    const meals = [
      meal("a", "2026-12-04T08:00", ["나", "다", "가"]),
      meal("b", "2026-12-04T12:00", ["다"]),
    ];
    const rises: MealRise[] = [{ mealId: "a", status: "ok", rise: 10 }, { mealId: "b", status: "ok", rise: 10 }];
    expect(rankFoods(meals, rises).low.map((f) => f.name)).toEqual(["다", "가", "나"]);
  });

  test("1회만 먹은 음식은 상승폭과 관계없이 두 목록 모두 뒤에 둔다", () => {
    const meals = [meal("a", "2026-12-04T08:00", ["밥"]), meal("b", "2026-12-05T08:00", ["밥"]), meal("c", "2026-12-06T08:00", ["케이크"]),
      meal("d", "2026-12-07T08:00", ["두부"]), meal("e", "2026-12-08T08:00", ["두부"]), meal("f", "2026-12-09T08:00", ["차"])];
    const rises = [40, 40, 120, 10, 10, 0].map((rise, i): MealRise => ({ mealId: "abcdef"[i], status: "ok", rise }));
    const res = rankFoods(meals, rises);
    expect(res.high.map((f) => f.name)).toEqual(["밥", "케이크"]);
    expect(res.low.map((f) => f.name)).toEqual(["두부", "차"]);
  });

  test("함께 먹은 음식을 자주 먹은 순서로 3개까지 알려준다", () => {
    const meals = [meal("a", "2026-12-04T08:00", ["밥", "김치", "국"]), meal("b", "2026-12-05T08:00", ["밥", "국", "김", "콩"]), meal("c", "2026-12-06T08:00", ["두유"])];
    const res = rankFoods(meals, ["a", "b", "c"].map((mealId): MealRise => ({ mealId, status: "ok", rise: 50 })));
    const together = (n: string) => res.high.find((f) => f.name === n)!.together;
    expect(together("밥")).toEqual(["국", "김", "김치"]);
    expect(together("두유")).toEqual([]);
  });

  test("제외 이유별 수와 대기 수", () => {
    const meals = ["a", "b", "c", "d", "e"].map((id) => meal(id, "2026-12-04T08:00", ["밥"]));
    const rises: MealRise[] = [
      { mealId: "a", status: "overlap", rise: null },
      { mealId: "b", status: "imprecise", rise: null },
      { mealId: "c", status: "imprecise", rise: null },
      { mealId: "d", status: "pending", rise: null },
      { mealId: "e", status: "ok", rise: 5 },
    ];
    expect(rankFoods(meals, rises)).toMatchObject({
      excluded: { imprecise: 2, unknown: 0, noBaseline: 0, warmup: 0, sparse: 0, overlap: 1 },
      pending: 1, used: 1,
    });
  });
});

test("상승폭 문구: 값, 대기 중, 계산하지 않은 이유", () => {
  expect(riseText({ mealId: "a", status: "ok", rise: 42 })).toBe("식후 2시간 +42 mg/dL");
  expect(riseText({ mealId: "a", status: "pending", rise: null })).toBe("혈당 데이터 대기 중");
  expect(riseText({ mealId: "a", status: "imprecise", rise: null })).toBe("상승폭 계산 안 함: 시각 부정확");
});

test("약·영양제: 식사 앞뒤에 먹어도 식사의 상승폭을 계산하고, 약·영양제 자체는 계산하지 않는다", () => {
  const r = mealRises([
    meal("s1", "2026-12-04T11:30", ["유산균"], { kind: "supplement" }), meal("m1", "2026-12-04T12:00", ["피자"]),
    meal("s2", "2026-12-04T13:00", ["비타민"], { kind: "supplement" }),
  ], curve());
  expect(r).toEqual([{ mealId: "m1", status: "ok", rise: 80 }]);
});

test.each(["아메리카노", "따뜻한 아메리카노", "아이스 아메리카노", "디카페인 따뜻한 아메리카노", "낙원 카페 - 따뜻한 아메리카노", "얼그레이차", "얼그레이티",
  "따뜻한 얼그레이차", "보리차", "녹차", "애플민트티", "물", "아메리카노 (그란데)", "G7 커피", "g7 커피"])("설탕과 우유가 없는 음료: %s", (name) => {
  expect(isPlainDrink(name)).toBe(true);
});

test.each(["카페라떼", "허니레몬티", "솔티드 크림 아메리카노", "호박팥차", "유자차", "밀크티", "커피", "G7 카페라떼", "제로콜라", "나물", "해산물", "아메리카노 케이크"])("그 밖의 음식과 음료: %s", (name) => {
  expect(isPlainDrink(name)).toBe(false);
});

test("차나 아메리카노만 마신 기록은 앞뒤 식사의 계산을 막지 않지만, 자신은 겹침으로 빠진다", () => {
  const r = mealRises([
    meal("tea", "2026-12-04T11:30", ["따뜻한 얼그레이차"]), meal("m1", "2026-12-04T12:00", ["피자"]),
    meal("coffee", "2026-12-04T13:00", ["아메리카노", "물"]),
  ], curve());
  expect(r.map((x) => [x.mealId, x.status])).toEqual([["tea", "overlap"], ["m1", "ok"], ["coffee", "overlap"]]);
});

test("음료를 음식과 함께 먹었거나 내용을 모르면 겹침으로 본다", () => {
  for (const other of [meal("x", "2026-12-04T13:00", ["아메리카노", "쿠키"]), meal("x", "2026-12-04T13:00", [], { unknown: true })]) {
    expect(mealRises([meal("m1", "2026-12-04T12:00", ["피자"]), other], curve())[0].status).toBe("overlap");
  }
});
