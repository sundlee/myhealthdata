import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { parseClarity, parseHealth } from "../lib/core/process";
import { toTimestamptz } from "../lib/db/convert";
import { uploadClarity, uploadHealth } from "../lib/data/upload";

const dir = join(__dirname, "fixtures");
const csv = readFileSync(join(dir, "clarity-sample.csv"), "utf8");
const json = readFileSync(join(dir, "health-sample.json"), "utf8");

type Call = { table: string; rows: any[]; opts?: any };
let calls: Call[];
let failTable: string | null;
const fake: any = {
  from(table: string) {
    const run = async (rows: any[], opts?: any) => {
      calls.push({ table, rows, opts });
      return { error: table === failTable ? { message: "boom" } : null };
    };
    return { upsert: run, insert: (rows: any[]) => run(rows) };
  },
};
beforeEach(() => { calls = []; failTable = null; });

test("CGM은 1000행씩 나눠 user_id,t 기준 upsert", async () => {
  const readings = parseClarity(csv);
  const res = await uploadClarity(fake, readings);
  expect(calls.filter(c => c.table === "cgm_readings").map(c => c.rows.length)).toEqual([1000, 152]);
  expect(calls[0].opts).toEqual({ onConflict: "user_id,t" });
  expect(res.rows).toBe(1152);
});
test("업로드 기록을 uploads에 남기고 파일 이름은 넣지 않는다", async () => {
  await uploadClarity(fake, parseClarity(csv));
  const u = calls.find(c => c.table === "uploads")!.rows[0];
  expect(u.kind).toBe("clarity");
  expect(u.export_day).toBeNull();
  expect(Object.keys(u)).not.toContain("file_name");
});
test("Health는 user_id,date,metric 기준 upsert", async () => {
  await uploadHealth(fake, parseHealth(json));
  expect(calls[0]).toMatchObject({ table: "health_daily", opts: { onConflict: "user_id,date,metric" } });
  expect(calls.find(c => c.table === "uploads")!.rows[0].kind).toBe("health");
});
test("오류는 그대로 던진다", async () => {
  failTable = "cgm_readings";
  await expect(uploadClarity(fake, parseClarity(csv))).rejects.toThrow("boom");
});
test("빈 측정값은 DB 호출 없이 오류", async () => {
  await expect(uploadClarity(fake, [])).rejects.toThrow("저장할 혈당 측정값이 없습니다.");
  expect(calls).toEqual([]);
});
test("uploads 범위 값", async () => {
  const readings = parseClarity(csv);
  await uploadClarity(fake, readings);
  const u = calls.find(c => c.table === "uploads")!.rows[0];
  expect(u.range_from).toBe(toTimestamptz(readings[0].t));
  expect(u.range_to).toBe(toTimestamptz(readings[readings.length - 1].t));
  calls = [];
  const h = parseHealth(json);
  await uploadHealth(fake, h);
  const dates = Object.values(h.series).flat().map(([d]) => d).sort();
  const hu = calls.find(c => c.table === "uploads")!.rows[0];
  expect(hu.range_from).toBe(`${dates[0]}T00:00:00+09:00`);
  expect(hu.range_to).toBe(`${dates[dates.length - 1]}T00:00:00+09:00`);
});

test("같은 t가 겹치면 마지막 값만 남기고 개수도 그에 맞춘다", async () => {
  const base = parseClarity(csv).slice(0, 3);
  const dup = [...base, { ...base[1], g: 999 }];
  const res = await uploadClarity(fake, dup);
  const rows = calls.find(c => c.table === "cgm_readings")!.rows;
  expect(rows.length).toBe(3);
  expect(rows.filter(r => r.g === 999).length).toBe(1);
  expect(res.rows).toBe(3);
  expect(calls.find(c => c.table === "uploads")!.rows[0].rows).toBe(3);
});
test("건강 데이터가 비어 있으면 DB 호출 없이 오류", async () => {
  await expect(uploadHealth(fake, { series: {}, exportDay: null })).rejects.toThrow("저장할 건강 데이터가 없습니다.");
  expect(calls).toEqual([]);
});
