import { expect, test } from "vitest";
import {
  fromTimestamptz, healthToRows, kstDate, readingToRow, rowToReading, rowsToHealth, toTimestamptz,
} from "../lib/db/convert";

test("naive ms ↔ timestamptz", () => {
  const naive = Date.parse("2026-12-04T11:00:00Z"); // 한국 11:00
  expect(toTimestamptz(naive)).toBe("2026-12-04T02:00:00.000Z");
  expect(fromTimestamptz("2026-12-04T11:00:00+09:00")).toBe(naive);
});
test("자정 근처 날짜는 한국 날짜", () => {
  expect(kstDate(Date.parse("2026-12-04T23:50:00Z"))).toBe("2026-12-04");
  expect(kstDate(fromTimestamptz("2026-12-04T15:10:00Z"))).toBe("2026-12-05"); // 한국 00:10
});
test("Reading 왕복", () => {
  const r = { t: Date.parse("2026-11-01T00:05:00Z"), g: 39, tid: "AAA", tx: 172800 };
  expect(rowToReading(readingToRow(r))).toEqual(r);
});
test("HealthData 왕복", () => {
  const h = { series: { steps: [["2026-11-01", 5000]] as [string, number][] }, exportDay: "2026-11-05" };
  expect(rowsToHealth(healthToRows(h), "2026-11-05")).toEqual(h);
});
