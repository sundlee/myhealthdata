import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parseClarity, splitSensors } from "../lib/core/process";
import { formatRise, periodOptions } from "../lib/core/insights";

const csv = readFileSync(join(__dirname, "fixtures", "clarity-sample.csv"), "utf8");

test("기간 선택지: 최근 90일 + 센서별", () => {
  const { flagged, sensors } = splitSensors(parseClarity(csv));
  expect(periodOptions(sensors, flagged).map(o => o.label)).toEqual(["최근 90일", "센서 1 · 10/30 ~ 11/02", "센서 2 · 11/03 ~ 11/04"]);
});

test("상승폭 표시: 양수만 + 기호", () => {
  expect([12, 0, -5].map(formatRise)).toEqual(["+12", "0", "-5"]);
});
