import { beforeEach, expect, test } from "vitest";
import { loadWindow } from "../lib/data/load";
import { toTimestamptz } from "../lib/db/convert";

/** 메모리 표로 흉내 낸 Supabase 클라이언트. select/eq/gte/order/limit/range만 지원한다. */
type Row = Record<string, any>;
let db: Record<string, Row[]>;
/** 동시에 진행 중인 CGM 요청 수와 그 최댓값 */
let cgmActive = 0, cgmMax = 0;
let ranges: { table: string; from: number; to: number }[];

function fakeSb(): any {
  return {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      const sorts: { col: string; asc: boolean }[] = [];
      let lim: [number, number] | null = null;
      let counted = false;
      const q: any = {
        select: (_c: string, o?: { count?: string }) => { counted = !!o?.count; return q; },
        eq: (c: string, v: any) => { filters.push(r => r[c] === v); return q; },
        gte: (c: string, v: any) => { filters.push(r => r[c] >= v); return q; },
        lt: (c: string, v: any) => { filters.push(r => r[c] < v); return q; },
        order: (col: string, o?: { ascending?: boolean }) => { sorts.push({ col, asc: o?.ascending !== false }); return q; },
        limit: (n: number) => { lim = [0, n - 1]; return q; },
        range: (a: number, b: number) => { ranges.push({ table, from: a, to: b }); lim = [a, b]; return q; },
        then(res: (v: any) => any, rej?: (e: any) => any) {
          let rows = (db[table] ?? []).filter(r => filters.every(f => f(r)));
          for (const { col, asc } of sorts.slice().reverse()) {
            rows = rows.slice().sort((x, y) => (x[col] < y[col] ? -1 : x[col] > y[col] ? 1 : 0) * (asc ? 1 : -1));
          }
          const count = counted ? rows.length : null;
          if (lim) rows = rows.slice(lim[0], lim[1] + 1);
          rows = rows.slice(0, 1000); // 서버의 한 번 응답 최대 행 수
          const cgm = table === "cgm_readings" ? 1 : 0;
          cgmMax = Math.max(cgmMax, cgmActive += cgm);
          return new Promise(r => setTimeout(r, 0)).then(() => { cgmActive -= cgm; return { data: rows, error: null, count }; }).then(res, rej);
        },
      };
      return q;
    },
  };
}

const NOW = Date.parse("2026-12-13T15:30:00Z"); // naive
const START = Date.parse("2026-09-14T00:00:00Z");

beforeEach(() => {
  ranges = []; cgmActive = 0; cgmMax = 0;
  db = { cgm_readings: [], health_daily: [], meals: [], weights: [], blood_pressures: [], day_notes: [], uploads: [] };
});

test("CGM 2500행을 1000행씩 3번 나눠 읽는다", async () => {
  for (let i = 0; i < 2500; i++) {
    db.cgm_readings.push({ t: toTimestamptz(START + i * 300000), g: 100, transmitter_id: "A", transmitter_secs: i * 300 });
  }
  const res = await loadWindow(fakeSb(), NOW);
  expect(ranges.filter(r => r.table === "cgm_readings").map(r => [r.from, r.to]))
    .toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  expect(res.readings.length).toBe(2500);
  expect(res.readings[0]).toEqual({ t: START, g: 100, tid: "A", tx: 0 });
});

test("CGM이 없으면 readings가 빈 배열이고 오류가 없다", async () => {
  const res = await loadWindow(fakeSb(), NOW);
  expect(res.readings).toEqual([]);
  expect(res.health).toBeNull();
  expect(res.meals).toEqual([]);
  expect(res.weights).toEqual([]);
  expect(res.notes).toEqual({});
});

test("health exportDay는 가장 최근 health 업로드의 export_day", async () => {
  db.health_daily.push({ date: "2026-12-01", metric: "steps", value: 5000 });
  db.uploads.push(
    { kind: "health", uploaded_at: "2026-12-12T01:00:00.000Z", export_day: "2026-12-12" },
    { kind: "health", uploaded_at: "2026-12-13T01:00:00.000Z", export_day: "2026-12-13" },
    { kind: "clarity", uploaded_at: "2026-12-13T02:00:00.000Z", export_day: null },
  );
  const res = await loadWindow(fakeSb(), NOW);
  expect(res.health).toEqual({ series: { steps: [["2026-12-01", 5000]] }, exportDay: "2026-12-13" });
});

test("경계에 걸린 센서는 그 센서의 처음부터 읽는다", async () => {
  const sensorStart = Date.parse("2026-09-10T08:00:00Z");
  db.cgm_readings.push(
    { t: toTimestamptz(Date.parse("2026-09-01T00:00:00Z")), g: 90, transmitter_id: "OLD", transmitter_secs: 1 },
    { t: toTimestamptz(sensorStart), g: 110, transmitter_id: "X", transmitter_secs: 0 },
    { t: toTimestamptz(START + 300000), g: 120, transmitter_id: "X", transmitter_secs: 9 },
  );
  const res = await loadWindow(fakeSb(), NOW);
  expect(res.readings.map(r => r.t)).toEqual([sensorStart, START + 300000]);
});

test("식사, 메모는 시작 날짜 이후만, 체중은 그 직전 기록 하나까지 앱 형식으로 읽는다", async () => {
  db.meals.push(
    { id: "m1", eaten_at: toTimestamptz(Date.parse("2026-12-04T11:30:00Z")), kind: "meal", time_precise: true, unknown: false, note: null, bookmarked: true,
      meal_items: [{ position: 1, name: "아메리카노", amount: null }, { position: 0, name: "샐러드", amount: "1그릇" }] },
    { id: "m0", eaten_at: toTimestamptz(Date.parse("2026-09-01T09:00:00Z")), kind: "meal", time_precise: true, unknown: false, note: null, meal_items: [] },
  );
  db.weights.push(
    { measured_on: "2026-12-09", measured_time: "07:10:00", kg: 88.0 },
    { measured_on: "2026-12-03", measured_time: null, kg: 89.4 },
    { measured_on: "2026-09-01", measured_time: null, kg: 90 },
    { measured_on: "2026-08-31", measured_time: null, kg: 91 },
  );
  db.day_notes.push({ date: "2026-12-05", note: "CGM 센서 교체" }, { date: "2026-09-01", note: "옛 메모" });
  const res = await loadWindow(fakeSb(), NOW);
  expect(res.meals).toEqual([{
    id: "m1", eatenAt: Date.parse("2026-12-04T11:30:00Z"), kind: "meal", timePrecise: true, unknown: false, note: null, bookmarked: true,
    items: [{ name: "샐러드", amount: "1그릇" }, { name: "아메리카노", amount: null }],
  }]);
  expect(res.weights).toEqual([{ date: "2026-09-01", time: null, kg: 90 }, { date: "2026-12-03", time: null, kg: 89.4 }, { date: "2026-12-09", time: "07:10", kg: 88.0 }]);
  expect(res.notes).toEqual({ "2026-12-05": "CGM 센서 교체" });
});

test("혈압은 시작 날짜 이후만 앱 형식으로 읽는다", async () => {
  db.blood_pressures.push(
    { measured_on: "2026-12-09", measured_time: "21:00:00", systolic: 118, diastolic: 76, pulse: null, note: null },
    { measured_on: "2026-12-09", measured_time: "07:10:00", systolic: 120, diastolic: 80, pulse: 65, note: "아침" },
    { measured_on: "2026-09-01", measured_time: "07:00:00", systolic: 130, diastolic: 85, pulse: 70, note: null },
  );
  const res = await loadWindow(fakeSb(), NOW);
  expect(res.bloodPressures).toEqual([
    { date: "2026-12-09", time: "07:10", systolic: 120, diastolic: 80, pulse: 65, note: "아침" },
    { date: "2026-12-09", time: "21:00", systolic: 118, diastolic: 76, pulse: null, note: null },
  ]);
});

test("health exportDay는 모든 health 업로드 중 가장 늦은 export_day", async () => {
  db.health_daily.push({ date: "2026-12-01", metric: "steps", value: 5000 });
  db.uploads.push(
    { kind: "health", uploaded_at: "2026-12-12T01:00:00.000Z", export_day: "2026-12-13" },
    { kind: "health", uploaded_at: "2026-12-13T01:00:00.000Z", export_day: "2026-12-10" },
  );
  const res = await loadWindow(fakeSb(), NOW);
  expect(res.health?.exportDay).toBe("2026-12-13");
});

test("CGM 두 번째 묶음부터는 동시에, 한 번에 6개까지만 요청하고 순서를 지킨다", async () => {
  for (let i = 0; i < 9500; i++) {
    db.cgm_readings.push({ t: toTimestamptz(START + i * 300000), g: 100, transmitter_id: "A", transmitter_secs: i * 300 });
  }
  const res = await loadWindow(fakeSb(), NOW);
  expect(res.readings.map(r => r.t)).toEqual(db.cgm_readings.map((_, i) => START + i * 300000));
  const cgm = ranges.filter(r => r.table === "cgm_readings").map(r => r.from);
  expect(cgm).toEqual([0, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000]);
  expect(cgmMax).toBe(6);
});

test("CGM이 정확히 1000행이면 한 번만 읽는다", async () => {
  for (let i = 0; i < 1000; i++) {
    db.cgm_readings.push({ t: toTimestamptz(START + i * 300000), g: 100, transmitter_id: "A", transmitter_secs: i * 300 });
  }
  expect((await loadWindow(fakeSb(), NOW)).readings).toHaveLength(1000);
  expect(ranges.filter(r => r.table === "cgm_readings")).toHaveLength(1);
});

test("식사 태그와 날짜 태그를 읽는다. 날짜 태그는 시작 날짜 이후만", async () => {
  db.meals.push({ id: "m1", eaten_at: toTimestamptz(START), kind: "meal", time_precise: true, unknown: false, note: null, bookmarked: false, tags: ["외식"], meal_items: [] });
  db.day_tags = [{ date: "2026-12-05", tags: ["여행"] }, { date: "2026-09-01", tags: ["옛날"] }];
  const res = await loadWindow(fakeSb(), NOW);
  expect(res.meals[0].tags).toEqual(["외식"]);
  expect(res.dayTags).toEqual({ "2026-12-05": ["여행"] });
});
