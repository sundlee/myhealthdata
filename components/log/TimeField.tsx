"use client";

import { useEffect, useRef, useState } from "react";
import { KST_MS } from "../../lib/db/convert";
import { LOG_START } from "../../lib/data/log";
import { useStepGuard } from "./useStepGuard";

function defaultTime(day?: string): string {
  const now = new Date(Date.now() + KST_MS).toISOString().slice(0, 16);
  return day && day !== now.slice(0, 10) ? `${day}T${now.slice(11)}` : now;
}

/**
 * 기록 폼이 함께 쓰는 날짜·시각 상태. 값은 "YYYY-MM-DDTHH:MM"이다.
 * initial이 있으면 수정 폼이다. 수정 폼은 시각을 자동으로 바꾸지 않는다.
 */
export function useTimeField({ initial, day, nowTick }: {
  initial?: string;
  /** 목록에서 고른 날짜(YYYY-MM-DD). 오늘이 아니면 시각 기본값을 그날 현재 시:분으로 한다. */
  day?: string;
  /** 값이 바뀌면 직접 고친 시각을 버리고 현재로 되돌린다(오늘 버튼). */
  nowTick?: number;
}) {
  const editing = initial !== undefined;
  const [value, setValue] = useState(() => initial ?? defaultTime(day));
  // 사용자가 시각을 직접 고치기 전까지는 탭이 다시 보이거나 포커스를 받을 때 기본 시각을 현재로 갱신한다.
  const touched = useRef(false);
  useEffect(() => {
    if (editing) return;
    const refresh = () => { if (!touched.current && document.visibilityState !== "hidden") setValue(defaultTime(day)); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => { document.removeEventListener("visibilitychange", refresh); window.removeEventListener("focus", refresh); };
  }, [editing, day]);
  useEffect(() => {
    if (editing || !nowTick) return;
    touched.current = false;
    setValue(defaultTime(day));
  }, [nowTick, editing, day]);

  const ok = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) && Number.isFinite(Date.parse(value + ":00Z"));
  return {
    value, ok,
    tooEarly: ok && value.slice(0, 10) < LOG_START,
    change: (next: string) => { touched.current = true; setValue(next); },
    /** 저장할 값. 직접 고치지 않은 새 기록은 저장하는 순간의 시각을 쓴다. */
    current: () => (!editing && !touched.current ? defaultTime(day) : value),
    reset: () => { touched.current = false; setValue(initial ?? defaultTime(day)); },
    /** 임시 저장할 값. 직접 고치지 않았으면 null이다. */
    draft: (editing ? value !== initial : touched.current) ? value : null,
    restore: (saved: string | null) => {
      touched.current = saved !== null;
      setValue(saved ?? initial ?? defaultTime(day));
    },
  };
}

export default function TimeField({ label, field }: { label: string; field: ReturnType<typeof useTimeField> }) {
  const stepGuard = useStepGuard();
  return (
    <label className="lf">
      <span>{label}</span>
      <input type="datetime-local" step={60} min={`${LOG_START}T00:00`} value={field.value} onKeyDown={stepGuard.onKeyDown}
        onChange={(e) => { if (!stepGuard.blocked(field.value, e.target.value)) field.change(e.target.value); }} />
    </label>
  );
}

type Measured = { date: string; time: string | null };

/** 시각을 모르는 지난 기록은 00:00으로 보여준다. 입력 칸은 시각 없는 값을 표시하지 못한다. */
export const joinTime = (m: Measured) => `${m.date}T${m.time ?? "00:00"}`;

/** 시각을 모르는 기록에서 00:00을 바꾸지 않았으면 시각을 만들어 내지 않고 null로 둔다. */
export function splitTime(value: string, initial?: Measured): Measured {
  const time = value.slice(11);
  return { date: value.slice(0, 10), time: initial?.time === null && time === "00:00" ? null : time };
}
