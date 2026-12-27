import type { SupabaseClient } from "@supabase/supabase-js";
import { fromTimestamptz } from "../db/convert";
import type { BloodPressureRow, DayNoteRow, MealItemRow, MealRow, WeightRow } from "../db/types";
import { paged } from "./log";

/** 직접 입력한 기록 전체. DB의 값 그대로다. 혈당과 Apple 건강은 원본 파일이 있으므로 넣지 않는다. */
export interface Records {
  meals: (Pick<MealRow, "eaten_at" | "kind" | "time_precise" | "unknown" | "note" | "tags" | "bookmarked">
    & { meal_items: Pick<MealItemRow, "position" | "name" | "amount">[] | null })[];
  weights: Pick<WeightRow, "measured_on" | "measured_time" | "kg" | "note">[];
  bloodPressures: Omit<BloodPressureRow, "id">[];
  dayNotes: DayNoteRow[];
  dayTags: { date: string; tags: string[] }[];
}

export async function loadRecords(sb: SupabaseClient): Promise<Records> {
  const [meals, weights, bloodPressures, dayNotes, dayTags] = await Promise.all([
    paged<Records["meals"][number]>((a, b) => sb.from("meals")
      .select("eaten_at, kind, time_precise, unknown, note, tags, bookmarked, meal_items(position, name, amount)")
      .order("eaten_at").order("id").range(a, b)),
    paged<Records["weights"][number]>((a, b) => sb.from("weights")
      .select("measured_on, measured_time, kg, note").order("measured_on").order("id").range(a, b)),
    paged<Records["bloodPressures"][number]>((a, b) => sb.from("blood_pressures")
      .select("measured_on, measured_time, systolic, diastolic, pulse, note").order("measured_on").order("id").range(a, b)),
    paged<DayNoteRow>((a, b) => sb.from("day_notes").select("date, note").order("date").range(a, b)),
    paged<Records["dayTags"][number]>((a, b) => sb.from("day_tags").select("date, tags").order("date").range(a, b)),
  ]);
  return { meals, weights, bloodPressures, dayNotes, dayTags };
}

const HEAD = ["날짜", "시각", "종류", "내용", "메모", "태그", "북마크", "시각 정확"];

function cell(s: string): string {
  // 엑셀이 수식으로 실행하지 않게 한다.
  const safe = /^[=+\-@]/.test(s) ? "'" + s : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** 기록 하나를 HEAD 순서의 글자 한 줄로 바꿔 날짜·시각순으로 돌려준다. 시각은 한국 시각이다. */
export function recordRows(r: Records): string[][] {
  const rows: string[][] = [];
  const add = (date: string, time: string | null, kind: string, text: string, note: string | null, tags: string[] = [], bookmark = "", precise = "") =>
    rows.push([date, time?.slice(0, 5) ?? "", kind, text, note ?? "", tags.join(", "), bookmark, precise]);

  for (const w of r.weights) add(w.measured_on, w.measured_time, "체중", `${Number(w.kg).toFixed(1)}kg`, w.note);
  for (const b of r.bloodPressures) {
    add(b.measured_on, b.measured_time, "혈압", `${b.systolic}/${b.diastolic}mmHg${b.pulse != null ? `, 맥박 ${b.pulse}bpm` : ""}`, b.note);
  }
  for (const n of r.dayNotes) add(n.date, null, "날짜 메모", "", n.note);
  for (const t of r.dayTags) add(t.date, null, "날짜 태그", "", null, t.tags);
  for (const m of r.meals) {
    const [date, time] = new Date(fromTimestamptz(m.eaten_at)).toISOString().split("T");
    const items = (m.meal_items ?? []).slice().sort((a, b) => a.position - b.position)
      .map((i) => (i.amount ? `${i.name} ${i.amount}` : i.name)).join(", ");
    add(date, time, m.kind === "meal" ? "식사" : "약·영양제", items || (m.unknown ? "내용 불명" : ""), m.note, m.tags,
      m.bookmarked ? "예" : "", m.time_precise ? "예" : "아니요");
  }
  const key = (x: string[]) => `${x[0]} ${x[1]}`;
  rows.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return rows;
}

/** 엑셀로 여는 CSV. 한 줄에 기록 하나를 쓴다. */
export function toCsv(r: Records): string {
  return "\uFEFF" + [HEAD, ...recordRows(r)].map((x) => x.map(cell).join(",") + "\r\n").join("");
}
