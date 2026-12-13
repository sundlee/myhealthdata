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
