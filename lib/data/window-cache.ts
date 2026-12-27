import type { SupabaseClient } from "@supabase/supabase-js";
import { kstDate } from "../db/convert";
import { loadWindow, type Loaded } from "./load";

/** at은 읽기 시작한 시각(naive ms)이다. */
export interface SharedWindow { at: number; loaded: Loaded }

/** 다른 기기에서 입력한 기록이 너무 늦게 보이지 않도록 짧게 둔다. */
const MAX_AGE_MS = 5 * 60_000;
let current: { at: number; data: Promise<SharedWindow> } | null = null;

/** 대시보드와 연관성 화면이 함께 쓰는 데이터. 화면을 옮길 때마다 다시 읽지 않는다. 메모리에만 둔다. */
export function sharedWindow(sb: SupabaseClient, now: number): Promise<SharedWindow> {
  if (current && now - current.at <= MAX_AGE_MS && kstDate(now) === kstDate(current.at)) return current.data;
  const entry = { at: now, data: loadWindow(sb, now).then((loaded) => ({ at: now, loaded })) };
  current = entry;
  entry.data.catch(() => { if (current === entry) current = null; });
  return entry.data;
}

/** 기록을 바꿨을 때 부른다. 다음에 새로 읽는다. */
export function invalidateWindow(): void {
  current = null;
}
