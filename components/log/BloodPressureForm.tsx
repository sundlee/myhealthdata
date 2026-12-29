"use client";

import { useId, useState } from "react";
import { isSignedOutError } from "../../lib/supabase/auth-guard";
import { LOG_START_MSG } from "../../lib/data/log";
import type { BloodPressureIn, BloodPressureValues } from "../../lib/core/types";
import TimeField, { joinTime, splitTime, useTimeField } from "./TimeField";
import { useDraft } from "./useDraft";

export interface BloodPressureFormProps {
  save: (b: BloodPressureIn, id?: string) => Promise<string>;
  /** 목록에서 고른 날짜(YYYY-MM-DD). */
  day?: string;
  /** 값이 바뀌면 직접 고친 시각을 버리고 현재로 되돌린다(오늘 버튼). */
  nowTick?: number;
  initial?: { id: string; bloodPressure: BloodPressureIn };
  /** 가장 최근 혈압. 새 기록 폼에서 고치지 않은 칸을 이 값으로 채운다. */
  last?: BloodPressureValues | null;
  onSaved?: () => void;
  onDelete?: (id: string) => Promise<void>;
}

type Range = readonly [min: number, max: number];
/** DB의 check 조건과 같다. */
const SYS: Range = [50, 300], DIA: Range = [20, 200], PULSE: Range = [20, 250];

/** 범위 안의 정수만 받는다. 아니면 null. */
const intIn = (text: string, [min, max]: Range): number | null => {
  const t = text.trim();
  const n = Number(t);
  return /^\d+$/.test(t) && n >= min && n <= max ? n : null;
};

interface StepFieldProps { label: string; name: string; value: string; onChange: (v: string) => void; range: Range; placeholder: string }

/** 양쪽의 −+ 버튼으로 1씩 바꾸는 정수 칸. 지금 값이 없거나 범위를 벗어나게 되면 버튼을 막는다. */
function StepField({ label, name, value, onChange, range, placeholder }: StepFieldProps) {
  const id = useId();
  const now = intIn(value, range);
  const stepButton = (by: 1 | -1, what: string, sign: string) => (
    <button type="button" className="btn" aria-label={`${name} 1 ${what}`}
      disabled={now === null || now + by < range[0] || now + by > range[1]}
      onClick={() => { if (now !== null) onChange(String(now + by)); }}>{sign}</button>
  );
  return (
    <div className="lf"><label htmlFor={id}>{label}</label>
      <div className="lf-step">
        {stepButton(-1, "줄이기", "−")}
        <input id={id} inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
        {stepButton(1, "늘리기", "+")}
      </div></div>
  );
}

export default function BloodPressureForm({ save, day, nowTick, initial, last, onSaved, onDelete }: BloodPressureFormProps) {
  const init = initial?.bloodPressure;
  const time = useTimeField({ initial: init && joinTime(init), day, nowTick });

  // null은 아직 고치지 않은 칸이다. 최근 혈압을 보여주고, 임시 저장에서는 입력으로 보지 않는다.
  const [sysEdit, setSystolic] = useState<string | null>(init ? String(init.systolic) : null);
  const [diaEdit, setDiastolic] = useState<string | null>(init ? String(init.diastolic) : null);
  const [pulseEdit, setPulse] = useState<string | null>(init ? String(init.pulse ?? "") : null);
  const systolic = sysEdit ?? String(last?.systolic ?? "");
  const diastolic = diaEdit ?? String(last?.diastolic ?? "");
  const pulse = pulseEdit ?? String(last?.pulse ?? "");
  const [note, setNote] = useState(init?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const draft = useDraft(day ? { kind: "bloodPressure", day, ...(initial ? { id: initial.id } : {}) } : null,
    { time: time.draft, systolic: sysEdit, diastolic: diaEdit, pulse: pulseEdit, note },
    (v) => { time.restore(v.time); setSystolic(v.systolic); setDiastolic(v.diastolic); setPulse(v.pulse); setNote(v.note); });

  const sys = intIn(systolic, SYS);
  const dia = intIn(diastolic, DIA);
  const bpm = intIn(pulse, PULSE);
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
        setSystolic(null); setDiastolic(null); setPulse(null); setNote("");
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
      <StepField label="수축기 혈압 (mmHg)" name="수축기 혈압" value={systolic} onChange={setSystolic} range={SYS} placeholder="50~300" />
      <StepField label="이완기 혈압 (mmHg)" name="이완기 혈압" value={diastolic} onChange={setDiastolic} range={DIA} placeholder="20~200" />
      <StepField label="맥박 (bpm)" name="맥박" value={pulse} onChange={setPulse} range={PULSE} placeholder="20~250 (선택)" />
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
