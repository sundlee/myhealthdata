import { useRef, type KeyboardEvent } from "react";
import { LOG_START } from "../../lib/data/log";

/**
 * 날짜 칸에서 위·아래 화살표 키로 시작일 전으로 넘어가는 변경을 가려낸다.
 * 숫자를 직접 치는 중간값(0002년 등)은 막지 않는다. 막으면 연도를 입력할 수 없다.
 */
export function useStepGuard() {
  const stepping = useRef(false);
  return {
    onKeyDown: (e: KeyboardEvent) => { stepping.current = e.key === "ArrowUp" || e.key === "ArrowDown"; },
    /** 빈 값도 막는다. Chrome은 연도 칸에서 최대 연도로 돌 때 값을 비운다. 상태를 바꾸지 않으면 React가 칸을 이전 값으로 되돌린다. */
    blocked: (current: string, next: string) =>
      stepping.current && next.slice(0, 10) < LOG_START && current.slice(0, 10) >= LOG_START,
  };
}
