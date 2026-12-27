/** DB 행 타입. 스펙 6.2의 열 이름 그대로이며 user_id는 뺀다. 시각은 timestamptz ISO 문자열이다. */
export interface CgmRow { t: string; g: number; transmitter_id: string; transmitter_secs: number | null }
export interface HealthRow { date: string; metric: string; value: number }
export interface MealRow {
  id: string; eaten_at: string; kind: "meal" | "supplement"; time_precise: boolean;
  unknown: boolean; note: string | null; tags: string[]; bookmarked: boolean; created_at: string; updated_at: string;
  legacy_key: string | null;
}
export interface MealItemRow { id: string; meal_id: string; position: number; name: string; amount: string | null }
export interface WeightRow {
  id: string; measured_on: string; measured_time: string | null; kg: number; note: string | null; legacy_key: string | null;
}
export interface BloodPressureRow {
  id: string; measured_on: string; measured_time: string | null;
  systolic: number; diastolic: number; pulse: number | null; note: string | null;
}
export interface DayNoteRow { date: string; note: string }
export interface UploadRow {
  id: string; kind: "clarity" | "health"; uploaded_at: string; rows: number;
  range_from: string; range_to: string; export_day: string | null;
}
