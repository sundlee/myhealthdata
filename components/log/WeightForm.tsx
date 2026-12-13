"use client";

import { useState } from "react";
import { KST_MS } from "../../lib/db/convert";
import type { WeightIn } from "../../lib/core/types";

export interface WeightFormProps {
  save: (w: WeightIn, id?: string) => Promise<string>;
  /** 목록에서 고른 날짜(YYYY-MM-DD). */
  day?: string;
  initial?: { id: string; weight: WeightIn };
  onSaved?: () => void;
  onDelete?: (id: string) => Promise<void>;
}

export default function WeightForm({ save, day, initial, onSaved, onDelete }: WeightFormProps) {
  const nowIso = () => new Date(Date.now() + KST_MS).toISOString();
  const [date, setDate] = useState(initial?.weight.date ?? day ?? nowIso().slice(0, 10));
  const [time, setTime] = useState(initial ? (initial.weight.time ?? "") : nowIso().slice(11, 16));
  const [kg, setKg] = useState(initial ? String(initial.weight.kg) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = Number(kg.replace(",", "."));
  const valid = kg.trim() !== "" && Number.isFinite(value) && value >= 20 && value <= 300;

  const [confirming, setConfirming] = useState(false);

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await save({ date, time: time || null, kg: value }, initial?.id);
      if (!initial) { setKg(""); setTime(nowIso().slice(11, 16)); }
      onSaved?.();
    } catch (e) {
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
    } catch (e) {
      console.error(e);
      setError("삭제하지 못했습니다. 다시 로그인한 뒤 삭제 버튼을 누르세요.");
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card logform">
      <label className="lf"><span>날짜</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="lf"><span>시각</span>
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
      <label className="lf"><span>체중 (kg)</span>
        <input inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} placeholder="20~300" /></label>
      {error && <div role="alert" className="lf-err">{error}</div>}
      <div className="lf-actions">
        <button type="button" className="btn primary" disabled={!valid || busy || !date}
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
