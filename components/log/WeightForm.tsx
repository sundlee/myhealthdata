"use client";

import { useEffect, useId, useRef, useState } from "react";
import { isSignedOutError } from "../../lib/supabase/auth-guard";
import { LOG_START_MSG } from "../../lib/data/log";
import type { WeightIn } from "../../lib/core/types";
import TimeField, { joinTime, splitTime, useTimeField } from "./TimeField";
import { useDraft } from "./useDraft";

export interface WeightFormProps {
  save: (w: WeightIn, id?: string) => Promise<string>;
  /** 목록에서 고른 날짜(YYYY-MM-DD). */
  day?: string;
  /** 값이 바뀌면 직접 고친 시각을 버리고 현재로 되돌린다(오늘 버튼). */
  nowTick?: number;
  initial?: { id: string; weight: WeightIn };
  /** 가장 최근 체중. 새 기록 폼의 체중 칸을 이 값으로 미리 채운다. */
  lastKg?: number | null;
  onSaved?: () => void;
  onDelete?: (id: string) => Promise<void>;
}

export default function WeightForm({ save, day, nowTick, initial, lastKg, onSaved, onDelete }: WeightFormProps) {
  const time = useTimeField({ initial: initial?.weight && joinTime(initial?.weight), day, nowTick });
  const [kg, setKg] = useState(initial ? String(initial.weight.kg) : lastKg != null ? String(lastKg) : "");
  // 체중 칸을 직접 고치기 전까지 최근 체중이 늦게 도착해도 채운다.
  const kgTouched = useRef(false);
  useEffect(() => {
    if (initial || kgTouched.current || lastKg == null) return;
    setKg(String(lastKg));
  }, [initial, lastKg]);
  const [note, setNote] = useState(initial?.weight.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draft = useDraft(day ? { kind: "weight", day, ...(initial ? { id: initial.id } : {}) } : null,
    // 미리 채운 최근 체중은 입력으로 보지 않는다.
    { time: time.draft, kg: initial || kgTouched.current ? kg : null, note },
    (v) => {
      time.restore(v.time); setNote(v.note);
      kgTouched.current = v.kg !== null;
      setKg(v.kg ?? (lastKg != null ? String(lastKg) : ""));
    });

  const value = Number(kg.replace(",", "."));
  const valid = kg.trim() !== "" && Number.isFinite(value) && value >= 20 && value <= 300;

  const kgId = useId();
  /** 0.1kg 단위로 옮긴 값. 지금 값이 없거나 범위를 벗어나면 null. 소수 오차를 피하려고 0.1kg를 1로 센다. */
  const stepped = (tenths: 1 | -1) => {
    const next = (Math.round(value * 10) + tenths) / 10;
    return valid && next >= 20 && next <= 300 ? next.toFixed(1) : null;
  };
  const stepButton = (tenths: 1 | -1, label: string, sign: string) => {
    const next = stepped(tenths);
    return (
      <button type="button" className="btn" aria-label={label} disabled={next === null}
        onClick={() => { if (next !== null) { kgTouched.current = true; setKg(next); } }}>{sign}</button>
    );
  };


  const [confirming, setConfirming] = useState(false);

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await save({
        ...splitTime(time.current(), initial?.weight), kg: value, note: note.trim() || null,
      }, initial?.id);
      draft.clear();
      if (!initial) { kgTouched.current = false; setKg(""); setNote(""); time.reset(); }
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
      {initial?.weight?.time === null && <div className="sub">시각이 없는 기록입니다. 00:00을 바꾸지 않으면 시각 없이 저장합니다.</div>}
      <div className="lf"><label htmlFor={kgId}>체중 (kg)</label>
        <div className="lf-step">
          {stepButton(-1, "0.1kg 줄이기", "−")}
          <input id={kgId} inputMode="decimal" value={kg} onChange={(e) => { kgTouched.current = true; setKg(e.target.value); }} placeholder="20~300" />
          {stepButton(1, "0.1kg 늘리기", "+")}
        </div></div>
      <label className="lf"><span>메모</span>
        <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {time.tooEarly && <div role="alert" className="lf-err">{LOG_START_MSG}</div>}
      {error && <div role="alert" className="lf-err">{error}</div>}
      <div className="lf-actions">
        <button type="button" className="btn primary" disabled={!valid || busy || !time.ok || time.tooEarly}
          onClick={submit}>
          {initial ? "수정 저장" : "저장"}
        </button>
        {initial && onDelete && (
          <button type="button" className="btn danger" disabled={busy} onClick={remove}>{confirming ? "삭제 확인" : "삭제"}</button>
        )}
      </div>
    </div>
  );
}
