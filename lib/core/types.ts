/** 식사 또는 영양제 기록. eatenAt은 naive ms(한국 벽시계 시각). items는 position 순서다. */
export interface MealIn {
  id: string;
  eatenAt: number;
  kind: "meal" | "supplement";
  timePrecise: boolean;
  unknown: boolean;
  note: string | null;
  bookmarked: boolean;
  tags?: string[];
  items: { name: string; amount: string | null }[];
}

/** 체중 기록. date는 "YYYY-MM-DD", time은 "HH:MM" 또는 null(시각을 모르는 지난 기록). */
export interface WeightIn { date: string; time: string | null; kg: number; note?: string | null }

/** 혈압 기록. date와 time은 WeightIn과 같다. pulse는 재지 않았으면 null이다. */
export interface BloodPressureIn {
  date: string; time: string | null; systolic: number; diastolic: number; pulse: number | null; note?: string | null;
}
/** 측정값만. 새 기록 폼을 미리 채울 때 쓴다. */
export type BloodPressureValues = Pick<BloodPressureIn, "systolic" | "diastolic" | "pulse">;

/** 혈당 차트에 그리는 식사 표시. t는 "YYYY-MM-DDTHH:MM"이다. (Task 6에서 만든다) */
/** 달리기나 수면 구간. 시각은 한국 시각 "YYYY-MM-DDTHH:MM"이다. */
export interface TimeSpan { from: string; to: string }

export interface MealMarker {
  t: string; label: string; precise: boolean; bookmarked: boolean; note: string | null;
  /** 혈당 상승폭 문구 */
  rise?: string;
}
