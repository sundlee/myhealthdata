import type { HealthData, Reading } from "../core/process";
import type { CgmRow, HealthRow } from "./types";

/** 앱 안의 시각은 "naive ms"다. 한국 벽시계 시각을 UTC로 읽은 값이다. DB는 진짜 timestamptz를 저장한다. */
export const KST_MS = 9 * 3_600_000;

export function toTimestamptz(naive: number): string {
  return new Date(naive - KST_MS).toISOString();
}

export function fromTimestamptz(iso: string): number {
  return Date.parse(iso) + KST_MS;
}

export function kstDate(naive: number): string {
  return new Date(naive).toISOString().slice(0, 10);
}

export function readingToRow(r: Reading): CgmRow {
  return { t: toTimestamptz(r.t), g: r.g, transmitter_id: r.tid, transmitter_secs: r.tx };
}

export function rowToReading(row: CgmRow): Reading {
  return { t: fromTimestamptz(row.t), g: row.g, tid: row.transmitter_id, tx: row.transmitter_secs };
}

export function healthToRows(h: HealthData): HealthRow[] {
  return Object.entries(h.series).flatMap(([metric, list]) =>
    list.map(([date, value]) => ({ date, metric, value })));
}

export function rowsToHealth(rows: HealthRow[], exportDay: string | null): HealthData {
  const series: Record<string, [string, number][]> = {};
  for (const r of rows) (series[r.metric] ??= []).push([r.date, r.value]);
  for (const list of Object.values(series)) list.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { series, exportDay };
}
