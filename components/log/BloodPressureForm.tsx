"use client";

import { useState } from "react";
import { isSignedOutError } from "../../lib/supabase/auth-guard";
import { LOG_START_MSG } from "../../lib/data/log";
import type { BloodPressureIn } from "../../lib/core/types";
import TimeField, { joinTime, splitTime, useTimeField } from "./TimeField";
import { useDraft } from "./useDraft";

export interface BloodPressureFormProps {
  save: (b: BloodPressureIn, id?: string) => Promise<string>;
  /** 목록에서 고른 날짜(YYYY-MM-DD). */
  day?: string;
  /** 값이 바뀌면 직접 고친 시각을 버리고 현재로 되돌린다(오늘 버튼). */
  nowTick?: number;
  initial?: { id: string; bloodPressure: BloodPressureIn };
  onSaved?: () => void;
  onDelete?: (id: string) => Promise<void>;
}

/** 범위 안의 정수만 받는다. 아니면 null. 범위는 DB의 check 조건과 같다. */
const intIn = (text: string, min: number, max: number): number | null => {
  const t = text.trim();
  const n = Number(t);
  return /^\d+$/.test(t) && n >= min && n <= max ? n : null;
};

export default function BloodPressureForm({ save, day, nowTick, initial, onSaved, onDelete }: BloodPressureFormProps) {
  const init = initial?.bloodPressure;
  const time = useTimeField({ initial: init && joinTime(init), day, nowTick });

  const [systolic, setSystolic] = useState(init ? String(init.systolic) : "");
  const [diastolic, setDiastolic] = useState(init ? String(init.diastolic) : "");
  const [pulse, setPulse] = useState(init?.pulse != null ? String(init.pulse) : "");
  const [note, setNote] = useState(init?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const draft = useDraft(day ? { kind: "bloodPressure", day, ...(initial ? { id: initial.id } : {}) } : null,
    { time: time.draft, systolic, diastolic, pulse, note },
    (v) => { time.restore(v.time); setSystolic(v.systolic); setDiastolic(v.diastolic); setPulse(v.pulse); setNote(v.note); });

  const sys = intIn(systolic, 50, 300);
  const dia = intIn(diastolic, 20, 200);
  const bpm = intIn(pulse, 20, 250);
  const reversed = sys !== null && dia !== null && sys <= dia;
  const valid = sys !== null && dia !== null && !reversed && (pulse.trim() === "" || bpm !== null);

  const submit = async () => {
    if (sys === null || dia === null) return;
    setBusy(true); setError(null);
    try {
      await save({
        ...splitTime(time.current(), init),
        systolic: sys, diastolic: dia, pulse: bpm, note: note.trim() || null,
      }, initial?.id);
      draft.clear();
      if (!initial) {
        setSystolic(""); setDiastolic(""); setPulse(""); setNote("");
        time.reset();
      }
      onSaved?.();
    } catch (e) {
      if (isSignedOutError(e)) return;
      console.error(e);
      setError("저장하지 못했습니다. 다시 로그인한 뒤 저장 버튼을 누르세요.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!initial || !onDelete) return;
    if (!confirming) { setConfirming(true); return; }
    setBusy(true); setError(null);
    try {
      await onDelete(initial.id);
      draft.clear();
    } catch (e) {
      if (isSignedOutError(e)) return;
      console.error(e);
      setError("삭제하지 못했습니다. 다시 로그인한 뒤 삭제 버튼을 누르세요.");
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card logform">
      {draft.notice}
      <TimeField label="측정 시각" field={time} />
      {init?.time === null && <div className="sub">시각이 없는 기록입니다. 00:00을 바꾸지 않으면 시각 없이 저장합니다.</div>}
      <label className="lf"><span>수축기 혈압 (mmHg)</span>
        <input inputMode="numeric" value={systolic} onChange={(e) => setSystolic(e.target.value)} placeholder="50~300" /></label>
      <label className="lf"><span>이완기 혈압 (mmHg)</span>
        <input inputMode="numeric" value={diastolic} onChange={(e) => setDiastolic(e.target.value)} placeholder="20~200" /></label>
      <label className="lf"><span>맥박 (bpm)</span>
        <input inputMode="numeric" value={pulse} onChange={(e) => setPulse(e.target.value)} placeholder="20~250 (선택)" /></label>
      <label className="lf"><span>메모</span>
        <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {reversed && <div role="alert" className="lf-err">수축기 혈압은 이완기 혈압보다 높아야 합니다.</div>}
      {time.tooEarly && <div role="alert" className="lf-err">{LOG_START_MSG}</div>}
      {error && <div role="alert" className="lf-err">{error}</div>}
      <div className="lf-actions">
        <button type="button" className="btn primary" disabled={!valid || busy || !time.ok || time.tooEarly} onClick={submit}>
          {initial ? "수정 저장" : "저장"}
        </button>
        {initial && onDelete && (
          <button type="button" className="btn danger" disabled={busy} onClick={remove}>{confirming ? "삭제 확인" : "삭제"}</button>
        )}
      </div>
    </div>
  );
}
