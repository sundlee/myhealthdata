import { describe, expect, test } from "vitest";
import { legacyMeals, parseCsv, parseCsvObjects, splitFood } from "../lib/core/legacy";

test.each([
  ["병아리콩 20g 1개", [{ name: "병아리콩 20g", amount: "1개" }]],
  ["피자 1+1/2조각", [{ name: "피자", amount: "1+1/2조각" }]],
  ["마카다미아 10알", [{ name: "마카다미아", amount: "10알" }]],
  ["땅콩 2줌", [{ name: "땅콩", amount: "2줌" }]],
  ["너구링 조금", [{ name: "너구링", amount: "조금" }]],
  ["잡곡 빵 절반 + 땅콩잼 2스푼", [{ name: "잡곡 빵 절반 + 땅콩잼", amount: "2스푼" }]],
  ["샐러드 (튀긴새우 + 푸즐리 + 당근볶음), 아이스 아메리카노 1잔",
    [{ name: "샐러드 (튀긴새우 + 푸즐리 + 당근볶음)", amount: null }, { name: "아이스 아메리카노", amount: "1잔" }]],
  ["오징어땅콩1/2, 포카칩1/3", [{ name: "오징어땅콩", amount: "1/2" }, { name: "포카칩", amount: "1/3" }]],
  ["우유 200m 1팩", [{ name: "우유 200m", amount: "1팩" }]],
  ["족발", [{ name: "족발", amount: null }]],
  ["샐러드 (오징어버터구이, 알감자구이, 가지튀김), 카페라떼 1잔",
    [{ name: "샐러드 (오징어버터구이, 알감자구이, 가지튀김)", amount: null }, { name: "카페라떼", amount: "1잔" }]],
  ["페스토닭가슴살샐러드볼(+ 에그스크램블, 호밀빵), 따뜻한 아메이카노 1잔",
    [{ name: "페스토닭가슴살샐러드볼(+ 에그스크램블, 호밀빵)", amount: null }, { name: "따뜻한 아메이카노", amount: "1잔" }]],
  ["족발, , 보쌈 ", [{ name: "족발", amount: null }, { name: "보쌈", amount: null }]],
])("splitFood(%s)", (food, expected) => expect(splitFood(food)).toEqual(expected));

describe("legacyMeals", () => {
  test("식사 줄 안의 고지혈증약은 약으로 뗀다 (m74)", () => {
    const r = legacyMeals({ id: "m74", date: "2026-11-28", hour: 12, type: "식사", food: "후라이드 닭꼬치 1입, 소시지 1/3, 옥수수 1/2, 고지혈증약" });
    expect(r.map(m => [m.legacyKey, m.kind, m.items.length])).toEqual([["m74", "meal", 3], ["m74-med", "supplement", 1]]);
  });
  test("고지혈증약 + 음료 (m88)", () => {
    const r = legacyMeals({ id: "m88", date: "2026-11-30", hour: 8, type: "식사", food: "고지혈증약, 따뜻한 아메리카노 1잔" });
    expect(r.map(m => [m.legacyKey, m.kind, m.items.length])).toEqual([["m88", "meal", 1], ["m88-med", "supplement", 1]]);
  });
  test("고지혈증약만 있는 식사 줄은 약만 남긴다", () => {
    const r = legacyMeals({ id: "m5", date: "2026-11-14", hour: 9, type: "식사", food: "고지혈증약" });
    expect(r.map(m => [m.legacyKey, m.kind])).toEqual([["m5-med", "supplement"]]);
  });
  test("약·영양제 줄은 이름을 그대로 둔다", () => {
    const r = legacyMeals({ id: "m9", date: "2026-11-14", hour: 21, type: "약·영양제", food: "고지혈증약 (외부약속으로 늦음)" });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ legacyKey: "m9", kind: "supplement", items: [{ name: "고지혈증약 (외부약속으로 늦음)", amount: null }] });
    expect(legacyMeals({ id: "m10", date: "2026-11-14", hour: 21, type: "약·영양제", food: "유산균 1캡슐" })[0].items)
      .toEqual([{ name: "유산균", amount: "1캡슐" }]);
  });
  test("?? 는 내용 불명, 항목 없음 (m14)", () => {
    expect(legacyMeals({ id: "m14", date: "2026-11-16", hour: 18, type: "식사", food: "??" })[0]).toMatchObject({ unknown: true, items: [] });
  });
  test("시각은 정각", () => {
    expect(legacyMeals({ id: "m1", date: "2026-11-13", hour: 12, type: "식사", food: "족발" })[0].eatenAt).toBe(Date.parse("2026-11-13T12:00:00Z"));
  });
});

describe("parseCsv", () => {
  test("따옴표 안의 쉼표, CRLF, 빈 칸", () => {
    const rows = parseCsvObjects('id,food,note\r\nm1,"a, b",\r\nm2,"say ""hi""",x\r\n');
    expect(rows).toEqual([{ id: "m1", food: "a, b", note: "" }, { id: "m2", food: 'say "hi"', note: "x" }]);
  });
  test("끝 줄바꿈이 없어도 된다", () => {
    expect(parseCsv("a,b\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });
});
