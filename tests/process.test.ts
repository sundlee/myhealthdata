import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { buildPayload, parseClarity, parseHealth, splitSensors } from "../lib/core/process";

const dir = join(__dirname, "fixtures");
const csv = readFileSync(join(dir, "clarity-sample.csv"), "utf8");
const json = readFileSync(join(dir, "health-sample.json"), "utf8");
const golden = JSON.parse(readFileSync(join(dir, "payload.golden.json"), "utf8"));

test("이동한 계산 코드가 이전과 같은 결과를 낸다", () => {
  const p = buildPayload(parseClarity(csv), parseHealth(json), "고정");
  expect(JSON.parse(JSON.stringify(p))).toEqual(golden);
});
test("센서 두 개로 나뉜다", () => {
  const { sensors } = splitSensors(parseClarity(csv));
  expect(sensors.map(s => s.no)).toEqual([1, 2]);
});

const sleepJson = (points: object[]) => JSON.stringify({
  export_date: "2026-11-05T09:00:00+09:00",
  metrics: [{ id: "HKCategoryTypeIdentifierSleepAnalysis", data_points: points }],
});

test("수면: 시작·끝 구간을 깬 날짜로 모으고 침대·깸은 뺀다", () => {
  const h = parseHealth(sleepJson([
    { start: "2026-11-01 23:30:00 +0900", end: "2026-11-02 03:00:00 +0900", value: 3 },
    { start: "2026-11-02 03:00:00 +0900", end: "2026-11-02 03:20:00 +0900", value: 2 },
    { start: "2026-11-02 03:20:00 +0900", end: "2026-11-02 05:00:00 +0900", value: 5 },
    { startDate: "2026-11-01 23:00:00 +0900", endDate: "2026-11-02 05:10:00 +0900", value: 0 },
  ]));
  expect(h.series.sleep).toEqual([["2026-11-02", 310]]);
});

test("수면: 시각 하나뿐이면 value(분)를 쓰고 정오 이후는 다음 날로 센다", () => {
  const h = parseHealth(sleepJson([
    { timestamp: "2026-11-01 23:00:00 +0900", value: 400 },
    { timestamp: "2026-11-03 01:00:00 +0900", value: 360 },
  ]));
  expect(h.series.sleep).toEqual([["2026-11-02", 400], ["2026-11-03", 360]]);
});

test("수면 기록이 없으면 sleep 지표도 없다", () => {
  expect(parseHealth(json).series.sleep).toBeUndefined();
  expect(buildPayload(parseClarity(csv), parseHealth(json), "고정").health.sleep).toEqual([]);
});
