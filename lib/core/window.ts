import type { Payload } from "./process";

const DAY = 86_400_000;
/** 대시보드가 불러오는 기간(일) */
export const WINDOW_DAYS = 90;

/** 한국 오늘 0시에서 90일 전 (naive ms) */
export function windowStart(nowNaive: number): number {
  return Math.floor(nowNaive / DAY) * DAY - WINDOW_DAYS * DAY;
}

/**
 * 경계 뒤 첫 측정값의 센서가 경계 앞에서 시작했으면 그 센서의 처음부터 읽는다.
 * 센서 교체 직후 제외 구간 계산이 잘리지 않게 하기 위해서다.
 */
export function snapToSensor(
  boundary: number, firstAfter: { t: number; tid: string } | null, firstOfTid: number | null,
): number {
  if (firstAfter === null || firstOfTid === null) return boundary;
  return Math.min(boundary, firstOfTid);
}

/** 첫 보기(전체 기간)의 이름을 "최근 90일"로 바꾼다. */
export function labelWindow(p: Payload): Payload {
  p.views[0].label = `최근 ${WINDOW_DAYS}일`;
  return p;
}
