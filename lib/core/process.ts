/**
 * Clarity CSV와 HealthExport JSON을 읽고 페이지에 쓸 통계를 계산한다.
 *
 * 이 파일은 브라우저와 Node에서 함께 쓴다. 그래서 Node 전용 모듈(fs 등)을 쓰지 않는다.
 * 대시보드와 업로드 화면(app/)이 이 파일을 직접 가져다 쓴다.
 * 개인정보(이름, 생년월일)는 읽지 않는다. 시각과 혈당 값만 사용한다.
 *
 * 시각 처리: CSV의 시각은 시간대 정보가 없는 현지 시각이다.
 * 이 코드는 그 시각을 UTC로 간주한 밀리초 값으로 다룬다. 그래서 PC 시간대에 영향을 받지 않는다.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const KST = 9 * HOUR;

/** 센서 교체 후 1일 동안의 측정값은 초기 오차로 보고 통계에서 뺀다. */
const SENSOR_WARMUP_HOURS = 24;

/**
 * 아침 기준 혈당 = 매일 기준 시각에 가장 가까운 측정값.
 * 기준 시각 앞뒤 MORNING_MAX_GAP_MIN분 안에 측정값이 없으면 그날은 비운다.
 * 기준 시각을 바꾸면 페이지의 섹션 이름과 설명도 함께 바뀐다.
 */
const MORNING_MINUTE = 5 * 60 + 30; // 05:30
const MORNING_MAX_GAP_MIN = 10;
const MORNING_TIME = [Math.floor(MORNING_MINUTE / 60), MORNING_MINUTE % 60].map(n => String(n).padStart(2, "0")).join(":");
const MORNING_LABEL = `오전 ${Math.floor(MORNING_MINUTE / 60)}시` + (MORNING_MINUTE % 60 ? ` ${MORNING_MINUTE % 60}분` : "");

// ---------- 타입 ----------
export interface Reading { t: number; g: number; tid: string; tx: number | null }
/** Apple 건강 데이터. series는 지표별 [날짜, 값] 목록이다. exportDay는 내보낸 날(한국 시각)이다. */
export interface HealthData { series: Record<string, [string, number][]>; exportDay: string | null }
export interface Flagged { t: number; g: number; excluded: boolean; sensor: number }
export interface Sensor { no: number; start: number; first: number; end: number; startKnown: boolean }
interface Bands { vlow: number; low: number; in: number; high: number; vhigh: number }
interface DailyRow {
  date: string; n: number; excluded: number; mean: number; tir: number; tbr: number;
  min: number; max: number; steps?: number | null; exercise?: number | null; morning?: number | null;
}
interface Summary {
  start: string; end: string; days: number; n: number; nAll: number; nExcluded: number;
  warmupHours: number; sensorStarts: string[]; mean: number; sd: number; cv: number;
  gmi: number; wear: number; min: number; max: number; bands: Bands;
  sensorStartKnown?: boolean; sensorFrom?: string; sensorTo?: string;
  morning?: { days: number; mean: number; min: number; max: number } | null;
}
/** time: 실제 측정 시각 "HH:MM" */
interface MorningDay { date: string; value: number; time: string }
type AgpRow = [number, number, number, number, number, number];
interface View {
  key: string; label: string; from: string; to: string;
  cgm: Summary; agp: AgpRow[]; daily: DailyRow[]; morning: MorningDay[];
}
type DaySeries = Map<string, number>;

// ---------- 공용 함수 ----------
const round = (v: number, digits = 0): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
const mean = (a: number[]): number => a.reduce((s, v) => s + v, 0) / a.length;
const pstdev = (a: number[]): number => {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length);
};
const pad = (n: number): string => String(n).padStart(2, "0");
/** UTC 기준 밀리초 -> "YYYY-MM-DD" */
const ymd = (t: number): string => new Date(t).toISOString().slice(0, 10);
/** UTC 기준 밀리초 -> "YYYY-MM-DDTHH:MM" */
const ymdhm = (t: number): string => new Date(t).toISOString().slice(0, 16);
export const md = (t: number): string => { const d = new Date(t); return `${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`; };
/** 시간대가 없는 "YYYY-MM-DDTHH:MM:SS"를 UTC로 간주해 읽는다. */
const parseNaive = (s: string): number => Date.parse(s + "Z");

/** 따옴표를 지원하는 간단한 CSV 파서 */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// ---------- 혈당 (Dexcom Clarity CSV) ----------
/** Clarity CSV 텍스트에서 혈당 측정값(EGV)만 읽는다. 환자 정보 행은 건너뛴다. */
export function parseClarity(text: string): Reading[] {
  const out: Reading[] = [];
  for (const row of parseCsv(text.replace(/^﻿/, "")).slice(1)) {
    if (row.length < 8 || row[2] !== "EGV" || !row[1]) continue;
    const v = row[7].trim().toLowerCase();
    let g: number;
    if (v === "low" || v === "낮음") g = 39;
    else if (v === "high" || v === "높음") g = 401;
    else {
      g = Math.round(Number(v));
      if (!v || Number.isNaN(g)) continue;
    }
    // 트랜스미터 시간 = 센서 시작 후 지난 초
    const tx = row[12] && /^\d+$/.test(row[12]) ? Number(row[12]) : null;
    out.push({ t: parseNaive(row[1]), g, tid: row[13] ?? "", tx });
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * 트랜스미터 ID가 바뀌면 새 센서로 본다.
 * 센서 시작 시각 = 첫 측정 시각 - 트랜스미터 시간.
 * 트랜스미터 시간이 없으면 첫 측정 시각을 시작으로 본다.
 * 단, 내보내기의 첫 센서는 그 경우 시작 시각을 알 수 없으므로 제외 구간을 두지 않는다.
 */
export function splitSensors(rows: Reading[]): { flagged: Flagged[]; sensors: Sensor[] } {
  const sensors: Sensor[] = [];
  rows.forEach((r, i) => {
    if (i === 0 || r.tid !== rows[i - 1].tid) {
      const known = r.tx !== null || i > 0;
      const start = r.tx !== null ? r.t - r.tx * 1000 : r.t;
      sensors.push({ no: sensors.length + 1, start, first: r.t, end: r.t, startKnown: known });
    }
    sensors[sensors.length - 1].end = r.t;
  });
  const win = SENSOR_WARMUP_HOURS * HOUR;
  let k = 0;
  const flagged = rows.map((r, i): Flagged => {
    if (i && r.tid !== rows[i - 1].tid) k++;
    const s = sensors[k];
    return { t: r.t, g: r.g, excluded: s.startKnown && r.t < s.start + win, sensor: s.no };
  });
  return { flagged, sensors };
}

function pct(sorted: number[], p: number): number {
  const k = (sorted.length - 1) * p / 100;
  const lo = Math.floor(k), hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (k - lo);
}

function bands(vals: number[]): Bands {
  const c = (f: (v: number) => boolean) => round(100 * vals.filter(f).length / vals.length, 1);
  return {
    vlow: c(v => v < 54),
    low: c(v => v >= 54 && v < 70),
    in: c(v => v >= 70 && v <= 180),
    high: c(v => v > 180 && v <= 250),
    vhigh: c(v => v > 250),
  };
}

function cgmSummary(all: Flagged[], starts: number[]): { summary: Summary; agp: AgpRow[]; daily: DailyRow[]; morning: MorningDay[] } {
  const excluded = all.filter(r => r.excluded);
  const rows = all.filter(r => !r.excluded);
  const vals = rows.map(r => r.g);
  const m = mean(vals), sd = pstdev(vals);
  const first = all[0].t, last = all[all.length - 1].t;
  const spanDays = (last - first) / DAY;
  const b = bands(vals);
  const summary: Summary = {
    start: ymd(first),
    end: ymd(last),
    days: round(spanDays, 1),
    n: vals.length,
    nAll: all.length,
    nExcluded: excluded.length,
    warmupHours: SENSOR_WARMUP_HOURS,
    sensorStarts: starts.map(s => ymdhm(s).replace("T", " ")),
    mean: round(m),
    sd: round(sd, 1),
    cv: round(100 * sd / m, 1),
    gmi: round(3.31 + 0.02392 * m, 1),
    // 착용률은 센서를 착용한 시간이므로 제외한 값도 센다.
    wear: round(Math.min(100, 100 * all.length / (spanDays * 288 + 1)), 1),
    min: Math.min(...vals),
    max: Math.max(...vals),
    bands: b,
  };

  // AGP: 15분 구간별 백분위
  const bins: number[][] = Array.from({ length: 96 }, () => []);
  for (const r of rows) {
    const d = new Date(r.t);
    bins[Math.floor((d.getUTCHours() * 60 + d.getUTCMinutes()) / 15)].push(r.g);
  }
  const agp: AgpRow[] = [];
  bins.forEach((bin, i) => {
    if (!bin.length) return;
    const s = bin.slice().sort((x, y) => x - y);
    const [p5, p25, p50, p75, p95] = [5, 25, 50, 75, 95].map(p => round(pct(s, p)));
    agp.push([i * 15 + 7.5, p5, p25, p50, p75, p95]);
  });

  // 일별 요약
  const days = new Map<string, number[]>();
  for (const r of rows) {
    const k = ymd(r.t);
    if (!days.has(k)) days.set(k, []);
    days.get(k)!.push(r.g);
  }
  const exDays = new Map<string, number>();
  for (const r of excluded) exDays.set(ymd(r.t), (exDays.get(ymd(r.t)) ?? 0) + 1);
  const daily: DailyRow[] = [...days.keys()].sort().map(date => {
    const v = days.get(date)!;
    const db = bands(v);
    return {
      date,
      n: v.length,
      excluded: exDays.get(date) ?? 0,
      mean: round(mean(v)),
      tir: db.in,
      tbr: round(db.low + db.vlow, 1),
      min: Math.min(...v),
      max: Math.max(...v),
    };
  });

  // 아침 기준 혈당: 날짜별로 기준 시각에 가장 가까운 측정값 (제외한 측정값은 쓰지 않는다)
  const best = new Map<string, { r: Flagged; gap: number }>();
  for (const r of rows) {
    const d = new Date(r.t);
    const gap = Math.abs(d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60 - MORNING_MINUTE);
    if (gap > MORNING_MAX_GAP_MIN) continue;
    const k = ymd(r.t), cur = best.get(k);
    if (!cur || gap < cur.gap) best.set(k, { r, gap });
  }
  const morning: MorningDay[] = [...best.keys()].sort().map(date => {
    const r = best.get(date)!.r;
    return { date, value: r.g, time: ymdhm(r.t).slice(11) };
  });
  const av = morning.map(a => a.value);
  summary.morning = av.length
    ? { days: av.length, mean: round(mean(av)), min: Math.min(...av), max: Math.max(...av) }
    : null;
  const morningByDate = new Map(morning.map(a => [a.date, a.value]));
  for (const row of daily) row.morning = morningByDate.get(row.date) ?? null;

  return { summary, agp, daily, morning };
}

// ---------- Apple 건강 (HealthExport JSON) ----------
const SUM_METRICS: Record<string, string> = {
  HKQuantityTypeIdentifierStepCount: "steps",
  HKQuantityTypeIdentifierDistanceWalkingRunning: "distance",
  HKQuantityTypeIdentifierAppleExerciseTime: "exercise",
  HKQuantityTypeIdentifierTimeInDaylight: "daylight",
};
const MEAN_METRICS: Record<string, string> = {
  HKQuantityTypeIdentifierWalkingHeartRateAverage: "walkHr",
  HKQuantityTypeIdentifierVO2Max: "vo2",
  HKQuantityTypeIdentifierHeartRateRecoveryOneMinute: "recovery",
};

interface HealthPoint {
  timestamp?: string; value: number;
  start?: string; end?: string; startDate?: string; endDate?: string;
  start_date?: string; end_date?: string;
}
interface HealthExport {
  export_date?: string;
  metrics?: { id?: string; data_points?: HealthPoint[] }[];
  category_metrics?: { id?: string; data_points?: HealthPoint[] }[];
}

/** 내보내기 앱의 버전에 따라 이름과 들어 있는 항목(metrics, category_metrics)이 다르다. */
const SLEEP_IDS = new Set(["HKCategoryTypeIdentifierSleepAnalysis", "Sleep Analysis"]);
/** HKCategoryValueSleepAnalysis 중 잠든 시간이 아닌 값: 0 침대에 있음, 2 깸. */
const NOT_ASLEEP = new Set([0, 2]);

/** 구간 사이가 이보다 짧으면 이어서 잔 것으로 본다. */
const SLEEP_GAP = 3 * HOUR;

/**
 * 수면 기록을 깬 날짜별 수면 시간(분)으로 모은다.
 * 시작·끝 시각이 있으면 value는 수면 단계다. 단계마다 구간이 나뉘므로 이어진 구간을 한 번의 잠으로 묶고, 그 잠이 끝난 날로 센다.
 * 여러 기기의 기록이 겹치면 한 번만 센다.
 * sleepStart와 sleepEnd는 그날 가장 긴 잠의 시작과 종료다. 깬 날 0시부터 센 분이고, 전날 밤에 잠들었으면 시작이 음수다.
 * 시각이 하나(timestamp)뿐이면 value를 수면 시간(분)으로 보고, 정오 이후 기록은 다음 날 아침의 수면으로 센다.
 */
function sleepByDay(points: HealthPoint[]): Record<"sleep" | "sleepStart" | "sleepEnd", [string, number][]> {
  const perDay = new Map<string, number>();
  const add = (day: string, min: number) => { if (min > 0) perDay.set(day, (perDay.get(day) ?? 0) + min); };
  const spans: { s: number; e: number; asleep: boolean }[] = [];
  for (const p of points) {
    const s = Date.parse(p.start ?? p.startDate ?? p.start_date ?? ""), e = Date.parse(p.end ?? p.endDate ?? p.end_date ?? "");
    if (Number.isFinite(s) && Number.isFinite(e)) {
      if (e > s) spans.push({ s, e, asleep: !NOT_ASLEEP.has(p.value) });
      continue;
    }
    const t = Date.parse(p.timestamp ?? "");
    if (!Number.isFinite(t)) continue;
    const local = t + KST;
    add(ymd(new Date(local).getUTCHours() >= 12 ? local + DAY : local), p.value);
  }
  spans.sort((a, b) => a.s - b.s);
  const longest = new Map<string, { s: number; e: number }>();
  // end: 이번 잠의 끝(깸과 침대 포함), from: 처음 잠든 때, counted: 마지막으로 잠들어 있던 때이자 이미 센 곳
  let end = -Infinity, from = 0, counted = -Infinity, ms = 0;
  const close = () => {
    if (!ms) return;
    const day = ymd(counted + KST), best = longest.get(day);
    add(day, ms / 60000);
    if (!best || counted - from > best.e - best.s) longest.set(day, { s: from, e: counted });
  };
  for (const x of spans) {
    if (x.s - end > SLEEP_GAP) { close(); end = -Infinity; ms = 0; }
    if (x.asleep) {
      if (!ms) from = x.s;
      ms += Math.max(0, x.e - Math.max(x.s, counted));
      counted = Math.max(counted, x.e);
    }
    end = Math.max(end, x.e);
  }
  close();
  const days = [...longest.keys()].sort();
  const minute = (day: string, t: number) => Math.floor((t + KST - Date.parse(day)) / 60000);
  return {
    sleep: [...perDay.keys()].sort().map(k => [k, perDay.get(k)!]),
    sleepStart: days.map(d => [d, minute(d, longest.get(d)!.s)]),
    sleepEnd: days.map(d => [d, minute(d, longest.get(d)!.e)]),
  };
}

const RUN_ID = "HKQuantityTypeIdentifierRunningSpeed";

/**
 * 달리기 속도를 측정한 구간의 시작과 종료를 날짜별로 모은다. 값은 시작한 날 0시부터 센 분이다.
 * 내보낸 파일에는 하루에 구간이 하나다. 여러 개면 처음 시작부터 마지막 종료까지로 본다.
 * 자정을 넘기면 종료가 1440보다 크다.
 */
function runsByDay(points: HealthPoint[]): { runStart: [string, number][]; runEnd: [string, number][] } {
  const perDay = new Map<string, [number, number]>();
  for (const p of points) {
    const s = Date.parse(p.start_date ?? "") + KST, e = Date.parse(p.end_date ?? "") + KST;
    if (!(e > s)) continue;
    const day = ymd(s), d0 = Date.parse(day), cur = perDay.get(day);
    const from = Math.floor((s - d0) / 60000), to = Math.floor((e - d0) / 60000);
    perDay.set(day, cur ? [Math.min(cur[0], from), Math.max(cur[1], to)] : [from, to]);
  }
  const days = [...perDay.keys()].sort();
  return { runStart: days.map(d => [d, perDay.get(d)![0]]), runEnd: days.map(d => [d, perDay.get(d)![1]]) };
}

/** HealthExport JSON 텍스트에서 필요한 지표만 날짜별로 모은다. */
export function parseHealth(text: string): HealthData {
  const d = JSON.parse(text) as HealthExport;
  if (!Array.isArray(d.metrics)) throw new Error("HealthExport JSON 형식이 아닙니다 (metrics 없음).");
  const exportDay = d.export_date ? ymd(Date.parse(d.export_date) + KST) : null;
  const out: Record<string, [string, number][]> = {};
  for (const m of [...d.metrics, ...(d.category_metrics ?? [])]) {
    const id = m.id ?? "";
    if (SLEEP_IDS.has(id)) {
      const sleep = sleepByDay(m.data_points ?? []);
      for (const [k, list] of Object.entries(sleep)) if (list.length) out[k] = list;
      continue;
    }
    if (id === RUN_ID) {
      const runs = runsByDay(m.data_points ?? []);
      if (runs.runStart.length) Object.assign(out, runs);
      continue;
    }
    const key = SUM_METRICS[id] ?? MEAN_METRICS[id];
    if (!key) continue;
    const perDay = new Map<string, number[]>();
    for (const p of m.data_points ?? []) {
      if (!p.timestamp) continue;
      const day = ymd(Date.parse(p.timestamp) + KST);
      if (!perDay.has(day)) perDay.set(day, []);
      perDay.get(day)!.push(p.value);
    }
    const agg = id in SUM_METRICS ? (v: number[]) => v.reduce((s, x) => s + x, 0) : mean;
    out[key] = [...perDay.keys()].sort().map(k => [k, agg(perDay.get(k)!)] as [string, number]);
  }
  return { series: out, exportDay };
}

// ---------- 페이지 데이터 만들기 ----------
/** 혈당 측정값과 Apple 건강 데이터(없으면 null)로 페이지가 쓰는 데이터를 만든다. */
export function buildPayload(readings: Reading[], health: HealthData | null, loadedAt: string) {
  if (!readings.length) throw new Error("혈당 측정값이 없습니다.");
  const sorted = readings.slice().sort((a, b) => a.t - b.t);
  const { flagged: rows, sensors } = splitSensors(sorted);
  const h: Record<string, DaySeries> = {};
  for (const [k, v] of Object.entries(health?.series ?? {})) h[k] = new Map(v);
  const exportDay = health?.exportDay ?? null;
  const steps: DaySeries = h.steps ?? new Map();
  const exercise: DaySeries = h.exercise ?? new Map();

  // Apple 건강 데이터는 첫 센서 부착 다음 날부터 쓴다.
  // 부착일의 하루 합계에는 부착 전 시간이 섞여 있기 때문이다.
  // 내보낸 날은 하루가 다 기록되지 않았으므로 뺀다.
  const healthFrom = ymd(sensors[0].start + DAY);
  const inRange = (date: string) => date >= healthFrom && (exportDay === null || date < exportDay);
  const series = (s: DaySeries | undefined, digits: number): [string, number][] =>
    [...(s ?? new Map<string, number>())]
      .filter(([k]) => inRange(k))
      .map(([k, v]) => [k, round(v, digits)]);
  const onOrAfter = inRange;

  // 보기: 전체 기간 + 센서별
  const makeView = (key: string, label: string, subset: Flagged[], starts: number[], extra: Partial<Summary>): View => {
    const { summary, agp, daily, morning } = cgmSummary(subset, starts);
    for (const row of daily) {
      const ok = onOrAfter(row.date);
      row.steps = ok && steps.has(row.date) ? round(steps.get(row.date)!) : null;
      row.exercise = ok && exercise.has(row.date) ? round(exercise.get(row.date)!) : null;
    }
    Object.assign(summary, extra);
    return { key, label, from: ymdhm(subset[0].t), to: ymdhm(subset[subset.length - 1].t), cgm: summary, agp, daily, morning };
  };

  const views: View[] = [makeView("all", "전체 기간", rows, sensors.filter(s => s.startKnown).map(s => s.start), {})];
  for (const s of sensors) {
    const subset = rows.filter(r => r.sensor === s.no);
    if (!subset.some(r => !r.excluded)) continue;
    views.push(makeView(`s${s.no}`, `센서 ${s.no} · ${md(s.start)} ~ ${md(s.end)}`, subset,
      s.startKnown ? [s.start] : [],
      { sensorStartKnown: s.startKnown, sensorFrom: ymdhm(s.start).replace("T", " "), sensorTo: ymdhm(s.end).replace("T", " ") }));
  }

  return {
    generated: loadedAt,
    hasHealth: health !== null,
    // 파일 이름에 이름이 들어 있으므로 종류만 표시한다.
    sources: health ? ["Dexcom Clarity CSV", "Apple 건강 JSON"] : ["Dexcom Clarity CSV"],
    warmupHours: SENSOR_WARMUP_HOURS,
    morningTime: MORNING_TIME,
    morningLabel: MORNING_LABEL,
    morningGap: MORNING_MAX_GAP_MIN,
    views,
    trace: rows.map(r => [ymdhm(r.t), r.g, r.excluded ? 1 : 0]),
    healthFrom,
    health: {
      steps: series(steps, 0),
      exercise: series(exercise, 0),
      vo2: series(h.vo2, 1),
      walkHr: series(h.walkHr, 1),
      /** 깬 날짜별 수면 시간(분). 내보낸 날 아침의 수면은 이미 끝났으므로 넣는다. */
      sleep: [...(h.sleep ?? new Map<string, number>())]
        .filter(([k]) => k >= healthFrom && (exportDay === null || k <= exportDay))
        .map(([k, v]): [string, number] => [k, round(v)]),
    },
  };
}

export type Payload = ReturnType<typeof buildPayload>;
