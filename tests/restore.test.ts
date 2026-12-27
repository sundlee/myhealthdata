import { beforeEach, expect, test } from "vitest";
import type { Records } from "../lib/data/export";
import { isBackup, parseBackup, planCount, planRestore, restoreRecords } from "../lib/data/restore";

const meal = (over: Partial<Records["meals"][number]> = {}): Records["meals"][number] => ({
  eaten_at: "2026-12-13T03:10:00+00:00", kind: "meal", time_precise: true, unknown: false, note: null, tags: [], bookmarked: false,
  meal_items: [{ position: 0, name: "두유", amount: "1개" }], ...over,
});
const EMPTY: Records = { meals: [], weights: [], bloodPressures: [], dayNotes: [], dayTags: [] };
const FULL: Records = {
  meals: [meal({ note: "메모", tags: ["외식"], bookmarked: true, time_precise: false }), meal({ kind: "supplement", meal_items: [{ position: 0, name: "유산균", amount: null }] })],
  weights: [{ measured_on: "2026-12-13", measured_time: "07:10:00", kg: 88.5, note: null }],
  bloodPressures: [{ measured_on: "2026-12-13", measured_time: null, systolic: 120, diastolic: 80, pulse: 65, note: null }],
  dayNotes: [{ date: "2026-12-13", note: "센서 교체" }],
  dayTags: [{ date: "2026-12-13", tags: ["여행"] }],
};
const file = (r: unknown) => JSON.stringify({ version: 1, exportedAt: "2026-12-27T13:00:00Z", ...(r as object) });

test("백업 파일을 읽으면 내보낸 기록 그대로다", () => {
  expect(parseBackup(file(FULL))).toEqual(FULL);
});

test("모르는 값은 버린다", () => {
  const r = parseBackup(file({ ...FULL, weights: [{ ...FULL.weights[0], user_id: "x", id: "y" }] }));
  expect(r.weights).toEqual(FULL.weights);
});

test.each([
  ["JSON이 아님", "abc"], ["다른 JSON", '{"metrics":[]}'], ["다른 버전", JSON.stringify({ version: 2, ...FULL })],
  ["표가 없음", file({ ...FULL, dayTags: undefined })],
])("백업 파일이 아니면 거부한다: %s", (_n, text) => {
  expect(() => parseBackup(text)).toThrow("이 앱에서 내보낸 JSON 백업 파일이 아닙니다.");
});

test.each([
  ["먹은 시각", { meals: [meal(), meal({ eaten_at: "어제" })] }, "식사 2번째"],
  ["종류", { meals: [meal({ kind: "x" as never })] }, "식사 1번째"],
  ["항목", { meals: [meal({ meal_items: [{ position: 0, name: 3 as never, amount: null }] })] }, "식사 1번째"],
  ["없는 날짜", { weights: [{ ...FULL.weights[0], measured_on: "2026-02-30" }] }, "체중 1번째"],
  ["체중", { weights: [{ ...FULL.weights[0], kg: -1 }] }, "체중 1번째"],
  ["혈압", { bloodPressures: [{ ...FULL.bloodPressures[0], systolic: 80, diastolic: 120 }] }, "혈압 1번째"],
  ["태그", { dayTags: [{ date: "2026-12-13", tags: "여행" }] }, "날짜 태그 1번째"],
])("값이 잘못된 파일은 위치를 알리고 전체를 거부한다: %s", (_n, over, where) => {
  expect(() => parseBackup(file({ ...EMPTY, ...over }))).toThrow(where);
});

test("isBackup: Apple 건강 파일과 구분한다", () => {
  expect(isBackup(file(FULL))).toBe(true);
  expect(isBackup('{"metrics":[]}')).toBe(false);
  expect(isBackup("abc")).toBe(false);
});

test("이미 있는 기록은 추가하지 않는다. 시각 표기가 달라도 같은 기록으로 본다", () => {
  const plan = planRestore(FULL, { ...FULL, meals: FULL.meals.map((m) => ({ ...m, eaten_at: "2026-12-13T12:10:00+09:00" })) });
  expect(plan.add).toEqual(EMPTY);
  expect(plan.kept).toBe(6);
});

test("백업 뒤에 내용을 고친 기록은 현재 내용을 그대로 둔다", () => {
  const plan = planRestore(FULL, {
    meals: FULL.meals.map((m) => ({ ...m, meal_items: [{ position: 0, name: "고침", amount: null }] })),
    weights: [{ ...FULL.weights[0], kg: 80 }], bloodPressures: [{ ...FULL.bloodPressures[0], systolic: 130 }],
    dayNotes: [{ date: "2026-12-13", note: "고침" }], dayTags: [{ date: "2026-12-13", tags: [] }],
  });
  expect(planCount(plan.add)).toBe(0);
});

test("같은 시각의 기록 두 개 중 지운 것만 추가한다", () => {
  const a = meal(), b = meal({ meal_items: [{ position: 0, name: "오이", amount: null }] });
  expect(planRestore({ ...EMPTY, meals: [a, b] }, { ...EMPTY, meals: [b] }).add.meals).toEqual([a]);
});

/** 쓰기를 기록하는 가짜 클라이언트. failOn 표에 쓰면 실패한다. */
let writes: { op: string; table: string; rows: any }[], db: Records, failOn: string | null;
const NAMES: Record<string, keyof Records> = { meals: "meals", weights: "weights", blood_pressures: "bloodPressures", day_notes: "dayNotes", day_tags: "dayTags" };
const fakeSb = () => ({
  from: (table: string) => {
    const done = (op: string, rows: any) => {
      writes.push({ op, table, rows });
      return Promise.resolve({ data: null, error: op !== "delete" && failOn === table ? { message: "boom" } : null });
    };
    let to = 0, from = 0;
    const q: any = {
      select: () => q, order: () => q, range: (a: number, b: number) => { from = a; to = b; return q; },
      then: (ok: any, no: any) => Promise.resolve({ data: db[NAMES[table]].slice(from, to + 1), error: null }).then(ok, no),
      insert: (rows: any) => done("insert", rows), upsert: (rows: any, o: any) => done(`upsert ${JSON.stringify(o)}`, rows),
      delete: () => ({ in: (_c: string, ids: any) => done("delete", ids) }),
    };
    return q;
  },
}) as never;
beforeEach(() => { writes = []; db = EMPTY; failOn = null; });
const of = (table: string) => writes.filter((w) => w.table === table).flatMap((w) => w.rows);

test("없는 기록만 저장하고, 식사 항목을 그 식사에 잇는다", async () => {
  db = { ...EMPTY, weights: FULL.weights };
  const r = await restoreRecords(fakeSb(), FULL);
  expect(planCount(r.add)).toBe(5);
  expect(of("weights")).toEqual([]);
  const meals = of("meals"), items = of("meal_items");
  expect(meals[0]).toEqual({ id: expect.any(String), eaten_at: "2026-12-13T03:10:00+00:00", kind: "meal", time_precise: false, unknown: false, note: "메모", tags: ["외식"], bookmarked: true });
  expect(items).toEqual([{ meal_id: meals[0].id, position: 0, name: "두유", amount: "1개" }, { meal_id: meals[1].id, position: 0, name: "유산균", amount: null }]);
  expect(of("blood_pressures")).toEqual(FULL.bloodPressures);
  expect(writes.find((w) => w.table === "day_notes")!.op).toContain('"ignoreDuplicates":true');
  expect(of("day_tags")).toEqual(FULL.dayTags);
  expect(writes.some((w) => w.op === "delete")).toBe(false);
});

test("많은 기록은 나눠 저장한다", async () => {
  const meals = Array.from({ length: 450 }, (_, i) => meal({ eaten_at: new Date(Date.parse("2026-12-01T00:00:00Z") + i * 60_000).toISOString() }));
  await restoreRecords(fakeSb(), { ...EMPTY, meals });
  expect(writes.filter((w) => w.table === "meals").map((w) => w.rows.length)).toEqual([200, 200, 50]);
  expect(of("meal_items")).toHaveLength(450);
});

test("항목을 저장하지 못하면 방금 넣은 식사를 되돌리고 실패를 알린다", async () => {
  failOn = "meal_items";
  await expect(restoreRecords(fakeSb(), FULL)).rejects.toThrow("boom");
  const ids = of("meals").filter((r: any) => typeof r === "object").map((r: any) => r.id);
  expect(writes.at(-1)).toEqual({ op: "delete", table: "meals", rows: ids });
});
