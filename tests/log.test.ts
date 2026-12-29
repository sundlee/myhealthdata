import { beforeEach, expect, test } from "vitest";
import { deleteBloodPressure, deleteMeal, deleteWeight, frequentItems, latestBloodPressure, latestWeight, listDay, loadDayRises, loadDayTags, loadItemHistory, saveBloodPressure, saveDayTags, saveMeal, saveWeight, suggestNames } from "../lib/data/log";
import { toTimestamptz } from "../lib/db/convert";

type Row = Record<string, any>;
let db: Record<string, Row[]>;
let ins: Record<string, Row[]>;
type Filt = [op: string, col: string, v: any];
let ups: { table: string; row: Row; id: any; filters: Filt[] }[];
let dels: { table: string; filters: Filt[] }[];
let failAt: number | null; // N번째 호출(1부터)이 오류를 돌려준다
let callNo: number;
let ranges: { table: string; from: number; to: number }[];
let seq: number;

/** 메모리 표로 흉내 낸 Supabase 클라이언트. */
function fakeSb(): any {
  return {
    from(table: string) {
      const filters: ((r: Row) => boolean)[] = [];
      const rec: Filt[] = [];
      let mode: "select" | "insert" | "update" | "delete" = "select";
      let payload: any;
      let sorts: { col: string; asc: boolean; nullsFirst: boolean }[] = [];
      let lim: [number, number] | null = null;
      let single = false;
      const q: any = {
        select: () => q,
        insert: (p: any) => { mode = "insert"; payload = p; return q; },
        update: (p: any) => { mode = "update"; payload = p; return q; },
        upsert: (p: any, o: { onConflict: string }) => { mode = "insert"; payload = { ...p, onConflict: o.onConflict }; return q; },
        delete: () => { mode = "delete"; return q; },
        single: () => { single = true; return q; },
        eq: (c: string, v: any) => { rec.push(["eq", c, v]); filters.push(r => r[c] === v); return q; },
        in: (c: string, v: any[]) => { rec.push(["in", c, v]); filters.push(r => v.includes(r[c])); return q; },
        gte: (c: string, v: any) => { rec.push(["gte", c, v]); filters.push(r => r[c] >= v); return q; },
        lt: (c: string, v: any) => { rec.push(["lt", c, v]); filters.push(r => r[c] < v); return q; },
        order: (col: string, o?: { ascending?: boolean; nullsFirst?: boolean; referencedTable?: string }) => {
          if (!o?.referencedTable) {
            const asc = o?.ascending !== false;
            sorts.push({ col, asc, nullsFirst: o?.nullsFirst ?? !asc }); // Postgres 기본값
          }
          return q;
        },
        range: (a: number, b: number) => { ranges.push({ table, from: a, to: b }); lim = [a, b]; return q; },
        then(res: (v: any) => any, rej?: (e: any) => any) {
          let data: any;
          if (++callNo === failAt) {
            if (mode === "update") ups.push({ table, row: payload, id: null, filters: rec });
            if (mode === "delete") dels.push({ table, filters: rec });
            if (mode === "insert") (ins[table] ??= []).push(...(Array.isArray(payload) ? payload : [payload]));
            return Promise.resolve({ data: null, error: { message: "boom" } }).then(res, rej);
          }
          if (mode === "insert") {
            const list = Array.isArray(payload) ? payload : [payload];
            (ins[table] ??= []).push(...list);
            data = list.map(() => ({ id: `id${++seq}` }));
            if (single) data = data[0];
          } else if (mode === "update") {
            const row = (db[table] ?? []).find(r => filters.every(f => f(r)));
            ups.push({ table, row: payload, id: row?.id, filters: rec });
            data = null;
          } else if (mode === "delete") {
            dels.push({ table, filters: rec });
            data = null;
          } else {
            let rows = (db[table] ?? []).filter(r => filters.every(f => f(r)));
            for (const { col, asc, nullsFirst } of sorts.slice().reverse()) {
              rows = rows.slice().sort((x, y) =>
                x[col] == null || y[col] == null
                  ? (Number(y[col] == null) - Number(x[col] == null)) * (nullsFirst ? 1 : -1)
                  : (x[col] < y[col] ? -1 : x[col] > y[col] ? 1 : 0) * (asc ? 1 : -1));
            }
            if (lim) rows = rows.slice(lim[0], lim[1] + 1);
            data = rows.slice(0, 1000);
          }
          return Promise.resolve({ data, error: null }).then(res, rej);
        },
      };
      return q;
    },
  };
}

const DAY = 86_400_000;
beforeEach(() => {
  db = { meals: [], meal_items: [], weights: [] }; ins = {}; ups = []; dels = []; ranges = []; seq = 0; failAt = null; callNo = 0;
});

test("추천: 앞부분 일치가 먼저", () => {
  expect(suggestNames(["따뜻한 아메리카노", "아메리카노", "아보카도", "두유"], "아")).toEqual(["아메리카노", "아보카도", "따뜻한 아메리카노"]);
});

test("자주 먹은 것: 30일 안, 횟수순, 마지막 양", () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  const items = [
    { name: "두유", amount: "1개", eatenAt: now - 1 * DAY }, { name: "두유", amount: "1/2", eatenAt: now - 2 * DAY },
    { name: "오이", amount: "1개", eatenAt: now - 3 * DAY },
    { name: "피자", amount: "1조각", eatenAt: now - 40 * DAY }, { name: "피자", amount: "1조각", eatenAt: now - 41 * DAY },
  ];
  expect(frequentItems(items, now)).toEqual([{ name: "두유", amount: "1개" }, { name: "오이", amount: "1개" }]);
});

test("자주 먹은 것: 시계 오차로 약간 미래인 기록도 센다", () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  expect(frequentItems([{ name: "두유", amount: "1개", eatenAt: now + 60_000 }], now)).toEqual([{ name: "두유", amount: "1개" }]);
});

test("항목 없는 식사는 저장하지 않는다", async () => {
  await expect(saveMeal(fakeSb(), { eatenAt: 0, kind: "meal", note: null, items: [] })).rejects.toThrow("항목이 없습니다");
});

test("저장할 때 eaten_at은 timestamptz, 이름은 정리", async () => {
  const id = await saveMeal(fakeSb(), { eatenAt: Date.parse("2026-12-13T11:42:00Z"), kind: "meal", note: null, items: [{ name: " 두유  ", amount: "1개" }, { name: "오이", amount: null }] });
  expect(ins.meals[0].eaten_at).toBe("2026-12-13T02:42:00.000Z");
  expect(ins.meals[0].time_precise).toBe(true);
  expect(ins.meals[0].unknown).toBe(false);
  expect(ins.meals[0]).not.toHaveProperty("user_id");
  expect(ins.meal_items[0]).toMatchObject({ meal_id: id, name: "두유", amount: "1개", position: 0 });
  expect(ins.meal_items[1]).toMatchObject({ name: "오이", position: 1 });
});

test("수정: 식사 행 갱신, 새 항목을 넣은 뒤 옛 항목 id만 지운다", async () => {
  db.meals.push({ id: "m1" });
  db.meal_items.push({ id: "i1", meal_id: "m1" }, { id: "i2", meal_id: "m1" }, { id: "i9", meal_id: "other" });
  const id = await saveMeal(fakeSb(), { eatenAt: Date.parse("2026-12-13T11:42:00Z"), kind: "supplement", note: "메모", items: [{ name: "비타민", amount: null }] }, "m1");
  expect(id).toBe("m1");
  expect(ups[0].table).toBe("meals");
  expect(ups[0].filters).toEqual([["eq", "id", "m1"]]);
  expect(ups[0].row).toMatchObject({ eaten_at: "2026-12-13T02:42:00.000Z", kind: "supplement", note: "메모" });
  expect(typeof ups[0].row.updated_at).toBe("string");
  expect(dels).toEqual([{ table: "meal_items", filters: [["in", "id", ["i1", "i2"]]] }]);
  expect(ins.meals).toBeUndefined();
  expect(ins.meal_items[0]).toMatchObject({ meal_id: "m1", name: "비타민", position: 0 });
});

test("수정 중 항목 입력이 실패하면 옛 항목을 지우지 않는다", async () => {
  db.meals.push({ id: "m1" });
  db.meal_items.push({ id: "i1", meal_id: "m1" });
  failAt = 3; // select, update, insert
  await expect(saveMeal(fakeSb(), { eatenAt: 0, kind: "meal", note: null, items: [{ name: "두유", amount: null }] }, "m1")).rejects.toThrow("boom");
  expect(dels).toEqual([]);
});

test("새 식사의 항목 입력이 실패하면 방금 만든 식사 행을 지운다", async () => {
  failAt = 2; // meals insert, meal_items insert
  await expect(saveMeal(fakeSb(), { eatenAt: 0, kind: "meal", note: null, items: [{ name: "두유", amount: null }] })).rejects.toThrow("boom");
  expect(dels).toEqual([{ table: "meals", filters: [["eq", "id", "id1"]] }]);
});

test("체중 저장: 시각 있음/없음, 수정", async () => {
  db.weights.push({ id: "w1" });
  await saveWeight(fakeSb(), { date: "2026-12-13", time: "07:10", kg: 88.2, note: "공복" });
  await saveWeight(fakeSb(), { date: "2026-12-13", time: null, kg: 88 }, "w1");
  expect(ins.weights[0]).toEqual({ measured_on: "2026-12-13", measured_time: "07:10", kg: 88.2, note: "공복" });
  expect(ups[0].filters).toEqual([["eq", "id", "w1"]]);
  expect(ups[0]).toMatchObject({ table: "weights", id: "w1", row: { measured_on: "2026-12-13", measured_time: null, kg: 88, note: null } });
});

test("식사 삭제는 meals 행을 지운다", async () => {
  await deleteMeal(fakeSb(), "m1");
  expect(dels).toEqual([{ table: "meals", filters: [["eq", "id", "m1"]] }]);
});

test("체중 삭제는 id로 지운다", async () => {
  await deleteWeight(fakeSb(), "w1");
  expect(dels).toEqual([{ table: "weights", filters: [["eq", "id", "w1"]] }]);
});

test("혈압 저장, 수정, 삭제", async () => {
  db.blood_pressures = [{ id: "b1" }];
  const b = { date: "2026-12-13", time: "07:10", systolic: 120, diastolic: 80, pulse: 65, note: "아침" };
  const row = { measured_on: "2026-12-13", measured_time: "07:10", systolic: 120, diastolic: 80, pulse: 65, note: "아침" };
  await saveBloodPressure(fakeSb(), b);
  expect(ins.blood_pressures).toEqual([row]);
  expect(await saveBloodPressure(fakeSb(), { ...b, pulse: null, note: undefined }, "b1")).toBe("b1");
  expect(ups[0]).toMatchObject({ table: "blood_pressures", id: "b1", row: { ...row, pulse: null, note: null } });
  await deleteBloodPressure(fakeSb(), "b1");
  expect(dels).toEqual([{ table: "blood_pressures", filters: [["eq", "id", "b1"]] }]);
});

test("하루 목록: 혈압을 시각순으로 넣고, 맥박이 없으면 뺀다", async () => {
  db.weights.push({ id: "w1", measured_on: "2026-12-13", measured_time: "07:30:00", kg: 88 });
  db.blood_pressures = [
    { id: "b2", measured_on: "2026-12-13", measured_time: "21:00:00", systolic: 118, diastolic: 76, pulse: null, note: null },
    { id: "b1", measured_on: "2026-12-13", measured_time: "07:10:00", systolic: 120, diastolic: 80, pulse: 65, note: "아침" },
    { id: "bx", measured_on: "2026-12-12", measured_time: null, systolic: 120, diastolic: 80, pulse: null, note: null },
  ];
  const res = await listDay(fakeSb(), "2026-12-13");
  expect(res.map((e) => [e.type, e.id, e.time, e.text])).toEqual([
    ["bloodPressure", "b1", "07:10", "120/80mmHg, 맥박 65bpm"],
    ["weight", "w1", "07:30", "체중 88.0kg"],
    ["bloodPressure", "b2", "21:00", "118/76mmHg"],
  ]);
  expect(res[0].bloodPressure).toEqual({ date: "2026-12-13", time: "07:10", systolic: 120, diastolic: 80, pulse: 65, note: "아침" });
});

test("하루 목록: 시각순, 시각 없는 체중이 먼저, 전체 기록 포함", async () => {
  const t = (s: string) => toTimestamptz(Date.parse(s));
  db.meals.push(
    { id: "m2", eaten_at: t("2026-12-13T19:00:00Z"), kind: "meal", note: null, tags: ["외식"], bookmarked: true, meal_items: [{ position: 1, name: "두유", amount: null }, { position: 0, name: "샐러드", amount: "1그릇" }] },
    { id: "m1", eaten_at: t("2026-12-13T08:05:00Z"), kind: "supplement", note: "n", meal_items: [{ position: 0, name: "비타민", amount: null }] },
    { id: "mx", eaten_at: t("2026-12-14T00:00:00Z"), kind: "meal", note: null, meal_items: [] },
    { id: "my", eaten_at: t("2026-12-12T23:59:00Z"), kind: "meal", note: null, meal_items: [] },
  );
  db.weights.push(
    { id: "w1", measured_on: "2026-12-13", measured_time: "07:10:00", kg: 88, note: "공복" },
    { id: "w0", measured_on: "2026-12-13", measured_time: null, kg: 89.44 },
    { id: "wx", measured_on: "2026-12-12", measured_time: null, kg: 90 },
  );
  const res = await listDay(fakeSb(), "2026-12-13");
  expect(res.map(e => [e.type, e.id, e.time, e.text])).toEqual([
    ["weight", "w0", "", "체중 89.4kg"],
    ["weight", "w1", "07:10", "체중 88.0kg"],
    ["supplement", "m1", "08:05", "비타민"],
    ["meal", "m2", "19:00", "샐러드 1그릇, 두유"],
  ]);
  expect(res[1].weight).toEqual({ date: "2026-12-13", time: "07:10", kg: 88, note: "공복" });
  expect(res[3].meal).toEqual({ eatenAt: Date.parse("2026-12-13T19:00:00Z"), kind: "meal", note: null, items: [{ name: "샐러드", amount: "1그릇" }, { name: "두유", amount: null }], tags: ["외식"], bookmarked: true });
});

test("항목 이력: 이름 2500행을 1000행씩 나눠 읽고, 최근 30일만 recent", async () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  for (let i = 0; i < 2500; i++) db.meal_items.push({ id: String(i).padStart(5, "0"), name: i % 2 ? "두유" : `음식${i % 50}` });
  db.meals.push(
    { id: "a", eaten_at: toTimestamptz(now - 1 * DAY), meal_items: [{ name: "두유", amount: "1개" }, { name: "오이", amount: null }] },
    { id: "b", eaten_at: toTimestamptz(now - 31 * DAY), meal_items: [{ name: "피자", amount: "1조각" }] },
  );
  const res = await loadItemHistory(fakeSb(), now);
  expect(ranges.filter(r => r.table === "meal_items").map(r => [r.from, r.to])).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  expect(res.names.length).toBe(26);
  expect(res.names).toEqual([...res.names].sort((a, b) => a.localeCompare(b, "ko")));
  expect(res.recent).toEqual([
    { name: "두유", amount: "1개", eatenAt: now - 1 * DAY },
    { name: "오이", amount: null, eatenAt: now - 1 * DAY },
  ]);
});

test("수정: 항목을 저장하므로 unknown을 해제하고, 시각이 바뀌었을 때만 time_precise를 true로", async () => {
  db.meals.push({ id: "m1" });
  const at = Date.parse("2026-12-13T11:00:00Z");
  await saveMeal(fakeSb(), { eatenAt: at, prevEatenAt: at + 600000, kind: "meal", note: null, items: [{ name: "두유", amount: null }] }, "m1");
  expect(ups[0].row).toMatchObject({ unknown: false, time_precise: true });
});

test("수정: 시각이 그대로면 time_precise를 보내지 않는다", async () => {
  db.meals.push({ id: "m1" });
  const at = Date.parse("2026-12-13T11:00:00Z");
  await saveMeal(fakeSb(), { eatenAt: at, prevEatenAt: at, kind: "meal", note: null, items: [{ name: "두유", amount: null }] }, "m1");
  expect(ups[0].row.unknown).toBe(false);
  expect(ups[0].row).not.toHaveProperty("time_precise");
});

test("항목 이력의 recent에 종류가 들어 있다", async () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  db.meals.push({ id: "s", eaten_at: toTimestamptz(now - DAY), kind: "supplement", meal_items: [{ name: "고지혈증약", amount: null }] });
  const res = await loadItemHistory(fakeSb(), now);
  expect(res.recent).toEqual([{ name: "고지혈증약", amount: null, eatenAt: now - DAY, kind: "supplement" }]);
});

test("최근 체중: 날짜·시각이 가장 늦은 기록", async () => {
  db.weights = [
    { id: "a", measured_on: "2026-12-10", measured_time: "07:00:00", kg: "80.0" },
    { id: "b", measured_on: "2026-12-12", measured_time: "06:00:00", kg: "79.1" },
    { id: "c", measured_on: "2026-12-12", measured_time: "21:00:00", kg: "79.6" },
  ];
  expect(await latestWeight(fakeSb())).toBe(79.6);
});

test("최근 체중: 기록 없으면 null", async () => {
  expect(await latestWeight(fakeSb())).toBeNull();
});

test("태그: 새 식사와 수정에 저장하고, 없으면 기존 태그를 건드리지 않는다", async () => {
  db.meals.push({ id: "m1" });
  const d = { eatenAt: 0, kind: "meal" as const, note: null, items: [{ name: "두유", amount: null }] };
  await saveMeal(fakeSb(), { ...d, tags: ["외식"] });
  await saveMeal(fakeSb(), { ...d, tags: [] }, "m1");
  await saveMeal(fakeSb(), d, "m1");
  expect(ins.meals[0].tags).toEqual(["외식"]);
  expect(ups[0].row.tags).toEqual([]);
  expect(ups[1].row).not.toHaveProperty("tags");
});

test("날짜 태그: 그 날짜만 읽고, 없으면 빈 목록", async () => {
  db.day_tags = [{ date: "2026-12-13", tags: ["여행"] }, { date: "2026-12-14", tags: ["회식"] }];
  expect(await loadDayTags(fakeSb(), "2026-12-13")).toEqual(["여행"]);
  expect(await loadDayTags(fakeSb(), "2026-12-15")).toEqual([]);
});

test("날짜 태그: 날짜별로 덮어쓰고, 비우면 행을 지운다", async () => {
  await saveDayTags(fakeSb(), "2026-12-13", ["여행", "회식"]);
  expect(ins.day_tags).toEqual([{ date: "2026-12-13", tags: ["여행", "회식"], onConflict: "user_id,date" }]);
  await saveDayTags(fakeSb(), "2026-12-13", []);
  expect(dels).toEqual([{ table: "day_tags", filters: [["eq", "date", "2026-12-13"]] }]);
});

test("날짜 태그: 저장과 조회 오류를 던진다", async () => {
  failAt = 1;
  await expect(loadDayTags(fakeSb(), "2026-12-13")).rejects.toThrow("boom");
  failAt = 2;
  await expect(saveDayTags(fakeSb(), "2026-12-13", ["여행"])).rejects.toThrow("boom");
});

test("북마크: 새 식사와 수정에 저장하고, 없으면 기존 값을 건드리지 않는다", async () => {
  db.meals.push({ id: "m1" });
  const d = { eatenAt: 0, kind: "meal" as const, note: null, items: [{ name: "두유", amount: null }] };
  await saveMeal(fakeSb(), { ...d, bookmarked: true });
  await saveMeal(fakeSb(), { ...d, bookmarked: false }, "m1");
  await saveMeal(fakeSb(), d, "m1");
  expect(ins.meals[0].bookmarked).toBe(true);
  expect(ups[0].row.bookmarked).toBe(false);
  expect(ups[1].row).not.toHaveProperty("bookmarked");
});

test("수정: 시각이 정확하다고 확인하면 시각을 바꾸지 않아도 time_precise를 켠다", async () => {
  const at = Date.parse("2026-12-13T11:42:00Z");
  const draft = { eatenAt: at, prevEatenAt: at, kind: "meal" as const, note: null, items: [{ name: "두유", amount: null }] };
  await saveMeal(fakeSb(), { ...draft, timePrecise: true }, "m1");
  expect(ups[0].row.time_precise).toBe(true);
  await saveMeal(fakeSb(), { ...draft, timePrecise: false }, "m1");
  expect(ups[1].row).not.toHaveProperty("time_precise");
});

test("하루 목록: 시각이 정확한지 알려준다", async () => {
  db.meals.push({ id: "m1", eaten_at: "2026-12-13T03:00:00.000Z", kind: "meal", time_precise: false, note: null, meal_items: [] });
  expect((await listDay(fakeSb(), "2026-12-13"))[0].meal!.timePrecise).toBe(false);
});

const naive = (s: string) => Date.parse(s + ":00Z");
const row = (id: string, at: string, over = {}) =>
  ({ id, eaten_at: toTimestamptz(naive(at)), kind: "meal", time_precise: true, unknown: false, ...over });
/** 5분 간격 측정값. at 시각부터 170이고 그 앞은 100이다. */
const cgm = (from: string, to: string, at: string, secs = 5 * 86_400) => {
  for (let t = naive(from); t <= naive(to); t += 300_000) {
    db.cgm_readings.push({ t: toTimestamptz(t), g: t >= naive(at) ? 170 : 100, transmitter_id: "A", transmitter_secs: secs + (t - naive(from)) / 1000 });
  }
};

test("하루 상승폭: 자정을 넘는 식후 2시간도 계산하고, 그날 식사만 돌려준다", async () => {
  db.cgm_readings = [];
  cgm("2026-12-13T18:00", "2026-12-14T04:00", "2026-12-14T00:30");
  db.meals.push(row("late", "2026-12-13T23:30"), row("next", "2026-12-14T02:00"), row("s", "2026-12-13T20:00", { kind: "supplement" }));
  expect(await loadDayRises(fakeSb(), "2026-12-13")).toEqual({ late: { mealId: "late", status: "ok", rise: 70 } });
});

test("하루 상승폭: 전날 밤과 다음 날 새벽의 식사와도 겹침을 확인한다", async () => {
  db.cgm_readings = [];
  cgm("2026-12-12T20:00", "2026-12-14T06:00", "2026-12-13T12:00");
  db.meals.push(row("prev", "2026-12-12T23:30"), row("a", "2026-12-13T00:30"), row("b", "2026-12-13T23:30"), row("next", "2026-12-14T00:30"));
  const r = await loadDayRises(fakeSb(), "2026-12-13");
  expect([r.a.status, r.b.status]).toEqual(["overlap", "overlap"]);
});

test("하루 상승폭: 그날 측정값이 없어도 뒤에 측정값이 있으면 대기 중이 아니다", async () => {
  db.cgm_readings = [];
  db.meals.push(row("a", "2026-12-13T12:00"));
  expect((await loadDayRises(fakeSb(), "2026-12-13")).a.status).toBe("pending");
  cgm("2026-12-20T00:00", "2026-12-20T01:00", "2026-12-20T00:00");
  expect((await loadDayRises(fakeSb(), "2026-12-13")).a.status).toBe("noBaseline");
});

test("하루 상승폭: 센서 교체 후 24시간은 계산하지 않는다", async () => {
  db.cgm_readings = [];
  cgm("2026-12-13T10:00", "2026-12-13T16:00", "2026-12-13T12:30", 3600);
  db.meals.push(row("a", "2026-12-13T12:00"));
  expect((await loadDayRises(fakeSb(), "2026-12-13")).a.status).toBe("warmup");
});

test("하루 상승폭: 식후에 마신 차는 겹침으로 보지 않는다", async () => {
  db.cgm_readings = [];
  cgm("2026-12-13T10:00", "2026-12-13T16:00", "2026-12-13T12:30");
  db.meals.push(row("a", "2026-12-13T12:00", { meal_items: [{ name: "피자" }] }), row("tea", "2026-12-13T13:00", { meal_items: [{ name: "녹차" }] }));
  expect((await loadDayRises(fakeSb(), "2026-12-13")).a).toEqual({ mealId: "a", status: "ok", rise: 70 });
});

test("최근 혈압: 측정일과 시각이 가장 늦은 기록. 없으면 null", async () => {
  expect(await latestBloodPressure(fakeSb())).toBeNull();
  db.blood_pressures = [
    { id: "a", measured_on: "2026-12-12", measured_time: null, systolic: 110, diastolic: 70, pulse: 60 },
    { id: "b", measured_on: "2026-12-12", measured_time: "21:00:00", systolic: 128, diastolic: 82, pulse: null },
    { id: "c", measured_on: "2026-12-11", measured_time: "22:00:00", systolic: 140, diastolic: 90, pulse: 70 },
  ];
  expect(await latestBloodPressure(fakeSb())).toMatchObject({ systolic: 128, diastolic: 82, pulse: null });
});
