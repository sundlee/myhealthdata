import { expect, test } from "vitest";
import { addTags } from "../lib/core/tags";

test("쉼표와 공백으로 태그를 나눈다", () => {
  expect(addTags([], "외식, 야식 과식\n회식，간식")).toEqual(["외식", "야식", "과식", "회식", "간식"]);
});

test("앞의 #과 빈 조각을 버린다", () => {
  expect(addTags(["외식"], " ,, #야식 ## ")).toEqual(["외식", "야식"]);
});

test("같은 태그는 대소문자와 자모 표현이 달라도 한 번만 넣는다", () => {
  expect(addTags(["외식", "Cafe"], "외식 cafe " + "외식".normalize("NFD"))).toEqual(["외식", "Cafe"]);
});
