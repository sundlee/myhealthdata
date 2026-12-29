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

const runJson = (points: object[]) => JSON.stringify({
  export_date: "2026-11-05T09:00:00+09:00",
  metrics: [{ id: "HKQuantityTypeIdentifierRunningSpeed", data_points: points }],
});

test("달리기: 시작과 종료를 한국 날짜의 0시부터 센 분으로 저장한다", () => {
  const h = parseHealth(runJson([
    { start_date: "2026-11-02T08:29:50Z", end_date: "2026-11-02T09:23:10Z", timestamp: "2026-11-02T08:29:50Z", value: 2.5 },
    { start_date: "2026-11-03T14:30:00Z", end_date: "2026-11-03T15:20:00Z", value: 2.5 },
  ]));
  // 두 번째는 한국 시각 23:30에 시작해 다음 날 00:20에 끝난다.
  expect(h.series).toEqual({
    runStart: [["2026-11-02", 1049], ["2026-11-03", 1410]],
    runEnd: [["2026-11-02", 1103], ["2026-11-03", 1460]],
  });
});

test("달리기: 같은 날 값이 여러 개면 처음 시작부터 마지막 종료까지로 본다", () => {
  const h = parseHealth(runJson([
    { start_date: "2026-11-02T09:00:00Z", end_date: "2026-11-02T09:30:00Z", value: 2 },
    { start_date: "2026-11-02T08:00:00Z", end_date: "2026-11-02T08:30:00Z", value: 2 },
  ]));
  expect(h.series).toEqual({ runStart: [["2026-11-02", 1020]], runEnd: [["2026-11-02", 1110]] });
});

test("달리기: 구간의 길이가 없거나 시각을 읽을 수 없으면 저장하지 않는다", () => {
  expect(parseHealth(runJson([
    { start_date: "2026-11-02T09:00:00Z", end_date: "2026-11-02T09:00:00Z", value: 2 },
    { timestamp: "2026-11-02T09:00:00Z", value: 2 },
  ])).series).toEqual({});
});

/** 내보내기 앱 1.4의 형식: 수면은 category_metrics에 있고 단계마다 구간이 하나다. */
const sleepCategoryJson = (points: [string, string, number][], exportDate = "2026-11-05T22:00:00+09:00") => JSON.stringify({
  export_date: exportDate, metrics: [],
  category_metrics: [{ id: "Sleep Analysis", data_points: points.map(([s, e, value]) => ({
    start_date: new Date(s + "+09:00").toISOString(), end_date: new Date(e + "+09:00").toISOString(), timestamp: new Date(s + "+09:00").toISOString(), value,
  })) }],
});

test("수면: category_metrics의 단계별 기록을 읽고, 자정 전에 끝난 단계도 깬 날짜로 모은다", () => {
  const h = parseHealth(sleepCategoryJson([
    ["2026-11-01T22:00:00", "2026-11-01T22:30:00", 3],
    ["2026-11-01T22:30:00", "2026-11-01T23:30:00", 4],
    ["2026-11-01T23:30:00", "2026-11-02T01:00:00", 2],
    ["2026-11-02T01:00:00", "2026-11-02T05:00:00", 5],
    ["2026-11-02T13:00:00", "2026-11-02T13:20:00", 1],
  ]));
  // 밤 330분에 그날 낮잠 20분을 더한다. 시작과 종료는 가장 긴 잠의 것이고, 깬 날 0시부터 센 분이다.
  expect(h.series).toEqual({ sleep: [["2026-11-02", 350]], sleepStart: [["2026-11-02", -120]], sleepEnd: [["2026-11-02", 300]] });
});

test("수면: 겹치는 기록은 한 번만 센다", () => {
  const h = parseHealth(sleepCategoryJson([
    ["2026-11-01T23:00:00", "2026-11-02T03:00:00", 1],
    ["2026-11-01T23:30:00", "2026-11-02T02:00:00", 3],
    ["2026-11-02T02:30:00", "2026-11-02T04:00:00", 5],
  ]));
  expect(h.series.sleep).toEqual([["2026-11-02", 300]]);
});

test("수면: 내보낸 날 아침의 수면은 이미 끝났으므로 화면에 보여준다", () => {
  const day = golden.views[0].to.slice(0, 10);
  const h = parseHealth(sleepCategoryJson([[`${day}T00:00:00`, `${day}T06:00:00`, 3]], `${day}T22:00:00+09:00`));
  expect(buildPayload(parseClarity(csv), h, "고정").health.sleep).toEqual([[day, 360]]);
});

test("수면: 시작과 종료는 침대에 있거나 깬 시간을 빼고 실제로 잠든 구간이다", () => {
  const h = parseHealth(sleepCategoryJson([
    ["2026-11-01T22:00:00", "2026-11-02T06:30:00", 0],
    ["2026-11-01T22:40:00", "2026-11-02T05:00:00", 3],
    ["2026-11-02T05:00:00", "2026-11-02T05:20:00", 2],
  ]));
  expect(h.series).toEqual({ sleep: [["2026-11-02", 380]], sleepStart: [["2026-11-02", -80]], sleepEnd: [["2026-11-02", 300]] });
});
