import type { SupabaseClient } from "@supabase/supabase-js";
import { loadRecords, type Records } from "./export";

const NOT_BACKUP = "이 앱에서 내보낸 JSON 백업 파일이 아닙니다.";
const CHUNK = 200;

/** 화면에 쓰는 이름. 순서대로 보여준다. */
const TABLES: [keyof Records, string][] = [
  ["meals", "식사"], ["weights", "체중"], ["bloodPressures", "혈압"], ["dayNotes", "날짜 메모"], ["dayTags", "날짜 태그"],
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** 값 하나를 확인한다. 맞지 않으면 던지고, parseBackup이 위치를 붙인다. */
function must<T>(ok: boolean, v: unknown): T {
  if (!ok) throw new Error("bad value");
  return v as T;
}
const str = (v: unknown) => must<string>(typeof v === "string", v);
const strOrNull = (v: unknown) => (v == null ? null : str(v));
const bool = (v: unknown) => must<boolean>(typeof v === "boolean", v);
const num = (v: unknown, min: number, max: number) => must<number>(typeof v === "number" && v >= min && v <= max, v);
const int = (v: unknown, min: number, max: number) => must<number>(Number.isInteger(num(v, min, max)), v);
const strings = (v: unknown) => must<unknown[]>(Array.isArray(v), v).map(str);
const day = (v: unknown) => {
  const s = str(v), t = Date.parse(s + "T00:00:00Z");
  return must<string>(/^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(t) && new Date(t).toISOString().startsWith(s), s);
};
const time = (v: unknown) => (v == null ? null : must<string>(typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(v), v));
const instant = (v: unknown) => must<string>(typeof v === "string" && /^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:?\d\d)$/.test(v) && !Number.isNaN(Date.parse(v)), v);

const READ: { [K in keyof Records]: (r: Obj) => Records[K][number] } = {
  meals: (r) => ({
    eaten_at: instant(r.eaten_at), kind: must<"meal" | "supplement">(r.kind === "meal" || r.kind === "supplement", r.kind),
    time_precise: bool(r.time_precise), unknown: bool(r.unknown), note: strOrNull(r.note), tags: strings(r.tags), bookmarked: bool(r.bookmarked),
    meal_items: must<unknown[]>(Array.isArray(r.meal_items ?? []), r.meal_items ?? []).map((it) => {
      const o = must<Obj>(isObj(it), it);
      return { position: int(o.position, 0, 10_000), name: str(o.name), amount: strOrNull(o.amount) };
    }),
  }),
  weights: (r) => ({ measured_on: day(r.measured_on), measured_time: time(r.measured_time), kg: num(r.kg, 1, 1000), note: strOrNull(r.note) }),
  bloodPressures: (r) => {
    const systolic = int(r.systolic, 50, 300);
    return {
      measured_on: day(r.measured_on), measured_time: time(r.measured_time), systolic, diastolic: int(r.diastolic, 20, Math.min(200, systolic - 1)),
      pulse: r.pulse == null ? null : int(r.pulse, 20, 250), note: strOrNull(r.note),
    };
  },
  dayNotes: (r) => ({ date: day(r.date), note: str(r.note) }),
  dayTags: (r) => ({ date: day(r.date), tags: strings(r.tags) }),
};

function backupObject(text: string): Obj | null {
  try {
    const d: unknown = JSON.parse(text);
    return isObj(d) && TABLES.every(([k]) => Array.isArray(d[k])) ? d : null;
  } catch {
    return null;
  }
}

/** 이 앱의 백업 파일인지 본다. Apple 건강 JSON과 구분할 때 쓴다. */
export const isBackup = (text: string): boolean => backupObject(text) !== null;

/** 백업 파일을 확인해 읽는다. 값이 하나라도 잘못됐으면 전체를 거부한다. 모르는 값은 버린다. */
export function parseBackup(text: string): Records {
  const d = backupObject(text);
  if (!d || d.version !== 1) throw new Error(NOT_BACKUP);
  const read = <K extends keyof Records>(key: K, label: string) => (d[key] as unknown[]).map((r, i) => {
    try {
      return READ[key](must<Obj>(isObj(r), r));
    } catch {
      throw new Error(`백업 파일의 ${label} ${i + 1}번째 값이 잘못되었습니다. 복원하지 않았습니다.`);
    }
  }) as Records[K];
  return {
    meals: read("meals", "식사"), weights: read("weights", "체중"), bloodPressures: read("bloodPressures", "혈압"),
    dayNotes: read("dayNotes", "날짜 메모"), dayTags: read("dayTags", "날짜 태그"),
  };
}

export interface RestorePlan { add: Records; kept: number }

/**
 * 현재 기록에 없는 것만 고른다. slot이 같으면 같은 기록으로 본다. 그래서 백업 뒤에 내용을 고친 기록은 다시 넣지 않는다.
 * 같은 slot에 기록이 여러 개면 내용이 같은 것끼리 먼저 짝짓고, 짝이 없는 것만 추가한다.
 */
function missing<T>(backup: T[], current: T[], slot: (r: T) => string, content: (r: T) => string): T[] {
  const left = new Map<string, string[]>();
  for (const r of current) left.set(slot(r), [...(left.get(slot(r)) ?? []), content(r)]);
  const unmatched = backup.filter((r) => {
    const have = left.get(slot(r)) ?? [], i = have.indexOf(content(r));
    if (i >= 0) have.splice(i, 1);
    return i < 0;
  });
  return unmatched.filter((r) => !left.get(slot(r))?.pop());
}

export function planRestore(backup: Records, current: Records): RestorePlan {
  const at = (r: { measured_on: string; measured_time: string | null }) => `${r.measured_on} ${r.measured_time?.slice(0, 5) ?? ""}`;
  const date = (r: { date: string }) => r.date;
  const same = () => "same"; // 날짜마다 하나뿐이다.
  const add: Records = {
    meals: missing(backup.meals, current.meals, (m) => `${m.kind} ${Date.parse(m.eaten_at)}`,
      (m) => JSON.stringify((m.meal_items ?? []).slice().sort((a, b) => a.position - b.position).map((it) => [it.name, it.amount]))),
    weights: missing(backup.weights, current.weights, at, (w) => Number(w.kg).toFixed(1)),
    bloodPressures: missing(backup.bloodPressures, current.bloodPressures, at, (b) => `${b.systolic}/${b.diastolic}`),
    dayNotes: missing(backup.dayNotes, current.dayNotes, date, same),
    dayTags: missing(backup.dayTags, current.dayTags, date, same),
  };
  return { add, kept: planCount(backup) - planCount(add) };
}

export const planCount = (r: Records): number => TABLES.reduce((n, [k]) => n + r[k].length, 0);

/** "식사 3건, 체중 1건" */
export function planText(r: Records): string {
  const supplements = r.meals.filter((m) => m.kind === "supplement").length;
  const counts: [string, number][] = [["식사", r.meals.length - supplements], ["약·영양제", supplements],
    ...TABLES.slice(1).map(([k, label]): [string, number] => [label, r[k].length])];
  return counts.filter(([, n]) => n > 0).map(([label, n]) => `${label} ${n}건`).join(", ");
}

function check({ error }: { error: { message: string } | null }): void {
  if (error) throw new Error(error.message);
}

function chunks<T>(rows: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += CHUNK) out.push(rows.slice(i, i + CHUNK));
  return out;
}

/** 식사와 항목을 함께 넣는다. 실패하면 이번에 넣은 식사를 지워, 항목 없는 식사가 남지 않게 한다. */
async function insertMeals(sb: SupabaseClient, meals: Records["meals"]): Promise<void> {
  const rows = meals.map(({ meal_items, ...m }) => ({ row: { id: crypto.randomUUID(), ...m }, items: meal_items ?? [] }));
  try {
    check(await sb.from("meals").insert(rows.map((r) => r.row)));
    const items = rows.flatMap((r) => r.items.map((it) => ({ meal_id: r.row.id, ...it })));
    if (items.length) check(await sb.from("meal_items").insert(items));
  } catch (e) {
    const { error } = await sb.from("meals").delete().in("id", rows.map((r) => r.row.id));
    if (error) throw new Error(`${(e as Error).message} (항목 없는 식사가 남았을 수 있습니다. 기록 화면에서 확인하세요.)`);
    throw e;
  }
}

/** 백업에서 현재 없는 기록만 추가한다. 있는 기록은 바꾸거나 지우지 않는다. 중간에 실패하면 다시 실행해도 된다. */
export async function restoreRecords(sb: SupabaseClient, backup: Records): Promise<RestorePlan> {
  // 미리 보기 뒤에 다른 기기에서 기록했을 수 있으므로 다시 비교한다.
  const plan = planRestore(backup, await loadRecords(sb));
  const { add } = plan;
  for (const c of chunks(add.meals)) await insertMeals(sb, c);
  for (const c of chunks(add.weights)) check(await sb.from("weights").insert(c));
  for (const c of chunks(add.bloodPressures)) check(await sb.from("blood_pressures").insert(c));
  const keep = { onConflict: "user_id,date", ignoreDuplicates: true };
  for (const c of chunks(add.dayNotes)) check(await sb.from("day_notes").upsert(c, keep));
  for (const c of chunks(add.dayTags)) check(await sb.from("day_tags").upsert(c, keep));
  return plan;
}
