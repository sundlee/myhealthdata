import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { buildPayload, parseClarity, parseHealth } from "../lib/core/process";
import { labelWindow, snapToSensor, windowStart } from "../lib/core/window";

const dir = join(__dirname, "fixtures");

test("오늘 0시에서 90일 전", () => {
  expect(windowStart(Date.parse("2026-12-13T15:30:00Z"))).toBe(Date.parse("2026-09-14T00:00:00Z"));
});
test("경계에 걸린 센서는 처음부터", () => {
  const b = Date.parse("2026-09-14T00:00:00Z");
  expect(snapToSensor(b, { t: b + 300000, tid: "X" }, Date.parse("2026-09-10T08:00:00Z"))).toBe(Date.parse("2026-09-10T08:00:00Z"));
  expect(snapToSensor(b, null, null)).toBe(b);
});
test("경계 이후에 시작한 센서는 경계 그대로", () => {
  const b = Date.parse("2026-09-14T00:00:00Z");
  expect(snapToSensor(b, { t: b + 3600000, tid: "Y" }, b + 3600000)).toBe(b);
});
test("첫 보기 이름은 최근 90일이고 통계는 그대로", () => {
  const golden = JSON.parse(readFileSync(join(dir, "payload.golden.json"), "utf8"));
  const p = labelWindow(buildPayload(
    parseClarity(readFileSync(join(dir, "clarity-sample.csv"), "utf8")),
    parseHealth(readFileSync(join(dir, "health-sample.json"), "utf8")), "고정"));
  expect(p.views[0].label).toBe("최근 90일");
  expect(JSON.parse(JSON.stringify(p.views[0].cgm))).toEqual(golden.views[0].cgm);
});
