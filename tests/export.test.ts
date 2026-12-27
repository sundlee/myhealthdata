import { expect, test } from "vitest";
import { loadRecords, toCsv, type Records } from "../lib/data/export";

const REC: Records = {
  meals: [
    { eaten_at: "2026-12-13T03:10:00+00:00", kind: "meal", time_precise: true, unknown: false, note: '맛있다, "최고"\n또', tags: ["외식", "점심"], bookmarked: true,
      meal_items: [{ position: 1, name: "두유", amount: null }, { position: 0, name: "샐러드", amount: "1그릇" }] },
    { eaten_at: "2026-12-12T15:30:00+00:00", kind: "supplement", time_precise: false, unknown: false, note: null, tags: [], bookmarked: false,
      meal_items: [{ position: 0, name: "유산균", amount: "1캡슐" }] },
  ],
  weights: [{ measured_on: "2026-12-13", measured_time: "07:10:00", kg: 88, note: "=1+1" }],
  bloodPressures: [{ measured_on: "2026-12-13", measured_time: null, systolic: 120, diastolic: 80, pulse: 65, note: null }],
  dayNotes: [{ date: "2026-12-13", note: "센서 교체" }],
  dayTags: [{ date: "2026-12-13", tags: ["여행"] }],
};

test("CSV: 한국 시각의 날짜·시각순으로 한 줄에 기록 하나를 쓴다", () => {
  const csv = toCsv(REC);
  expect(csv.startsWith("\uFEFF날짜,시각,종류,내용,메모,태그,북마크,시각 정확\r\n")).toBe(true);
  expect(csv.slice(csv.indexOf("\r\n") + 2)).toBe([
    "2026-12-13,,혈압,\"120/80mmHg, 맥박 65bpm\",,,,",
    "2026-12-13,,날짜 메모,,센서 교체,,,",
    "2026-12-13,,날짜 태그,,,여행,,",
    "2026-12-13,00:30,약·영양제,유산균 1캡슐,,,,아니요",
    "2026-12-13,07:10,체중,88.0kg,'=1+1,,,",
    "2026-12-13,12:10,식사,\"샐러드 1그릇, 두유\",\"맛있다, \"\"최고\"\"\n또\",\"외식, 점심\",예,예",
    "",
  ].join("\r\n"));
});

test("모든 기간의 기록을 1000행씩 끝까지 읽고 user_id는 요청하지 않는다", async () => {
  const cols: Record<string, string> = {}, sizes: Record<string, number> = { meals: 2300 };
  const sb = { from: (table: string) => {
    let range = [0, 0];
    const q: any = {
      select: (c: string) => { cols[table] = c; return q; }, order: () => q,
      range: (a: number, b: number) => { range = [a, b]; return q; },
      then: (ok: any, no: any) => Promise.resolve({
        data: Array.from({ length: Math.max(0, Math.min(sizes[table] ?? 0, range[1] + 1) - range[0]) }, (_, i) => ({ n: range[0] + i })), error: null,
      }).then(ok, no),
    };
    return q;
  } } as any;
  const r = await loadRecords(sb);
  expect(r.meals).toHaveLength(2300);
  expect(r.meals[2299]).toEqual({ n: 2299 });
  expect(Object.keys(cols).sort()).toEqual(["blood_pressures", "day_notes", "day_tags", "meals", "weights"]);
  expect(Object.values(cols).join()).not.toMatch(/user_id|\*/);
});
