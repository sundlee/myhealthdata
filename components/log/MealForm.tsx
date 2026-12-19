"use client";

import { useEffect, useRef, useState } from "react";
import { KST_MS } from "../../lib/db/convert";
import { isSignedOutError } from "../../lib/supabase/auth-guard";
import { LOG_START, LOG_START_MSG, suggestNames, type MealDraft } from "../../lib/data/log";
import { addTags } from "../../lib/core/tags";
import BookmarkIcon from "./BookmarkIcon";
import TagInput from "./TagInput";
import { useStepGuard } from "./useStepGuard";

type Item = { name: string; amount: string | null };

export interface MealFormProps {
  kind: "meal" | "supplement";
  save: (d: MealDraft, id?: string) => Promise<string>;
  names: string[];
  frequent: { name: string; amount: string | null }[];
  /** 목록에서 고른 날짜(YYYY-MM-DD). 오늘이 아니면 시각 기본값을 그날 현재 시:분으로 한다. */
  day?: string;
  /** 값이 바뀌면 직접 고친 시각을 버리고 현재로 되돌린다(오늘 버튼). */
  nowTick?: number;
  initial?: { id: string; draft: MealDraft };
  onSaved?: () => void;
  onDelete?: (id: string) => Promise<void>;
}

const toInput = (naive: number) => new Date(naive).toISOString().slice(0, 16);

export function defaultTime(day?: string): string {
  const now = toInput(Date.now() + KST_MS);
  return day && day !== now.slice(0, 10) ? `${day}T${now.slice(11)}` : now;
}

export default function MealForm({ kind, save, names, frequent, day, nowTick, initial, onSaved, onDelete }: MealFormProps) {
  const [time, setTime] = useState(() => (initial ? toInput(initial.draft.eatenAt) : defaultTime(day)));
  // 사용자가 시각을 직접 고치기 전까지는 탭이 다시 보이거나 포커스를 받을 때 기본 시각을 현재로 갱신한다.
  const touched = useRef(false);
  useEffect(() => {
    if (initial) return;
    const refresh = () => { if (!touched.current && document.visibilityState !== "hidden") setTime(defaultTime(day)); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => { document.removeEventListener("visibilitychange", refresh); window.removeEventListener("focus", refresh); };
  }, [initial, day]);
  useEffect(() => {
    if (initial || !nowTick) return;
    touched.current = false;
    setTime(defaultTime(day));
  }, [nowTick, initial, day]);
  const stepGuard = useStepGuard();
  const [items, setItems] = useState<Item[]>(() => initial?.draft.items.map((i) => ({ ...i })) ?? []);
  const [note, setNote] = useState(initial?.draft.note ?? "");
  const [tags, setTags] = useState<string[]>(() => initial?.draft.tags ?? []);
  const [bookmarked, setBookmarked] = useState(initial?.draft.bookmarked ?? false);
  const [tagText, setTagText] = useState("");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const label = kind === "supplement" ? "약·영양제" : "식사";
  const suggestions = suggestNames(names, name);

  const addItem = (n: string, a: string | null) => {
    const trimmed = n.trim();
    if (!trimmed) return;
    setItems((cur) => [...cur, { name: trimmed, amount: a?.trim() ? a.trim() : null }]);
    setName(""); setAmount("");
  };

  const [confirming, setConfirming] = useState(false);
  const timeOk = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time) && Number.isFinite(Date.parse(time + ":00Z"));

  const tooEarly = timeOk && time.slice(0, 10) < LOG_START;

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const at = !initial && !touched.current ? defaultTime(day) : time;
      await save({
        eatenAt: Date.parse(at + ":00Z"), kind, note: note.trim() || null, items,
        ...(kind === "meal" ? { tags: addTags(tags, tagText), bookmarked } : {}),
        ...(initial ? { prevEatenAt: initial.draft.eatenAt } : {}),
      }, initial?.id);
      if (!initial) {
        touched.current = false;
        setItems([]); setNote(""); setTags([]); setTagText(""); setBookmarked(false); setName(""); setAmount(""); setTime(defaultTime(day));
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
      <label className="lf">
        <span>먹은 시각</span>
        <input type="datetime-local" step={60} min={`${LOG_START}T00:00`} value={time} onKeyDown={stepGuard.onKeyDown}
          onChange={(e) => { if (stepGuard.blocked(time, e.target.value)) return; touched.current = true; setTime(e.target.value); }} />
      </label>

      {kind === "meal" && (
        <button type="button" className="btn lf-bm" aria-pressed={bookmarked} onClick={() => setBookmarked((b) => !b)}>
          <BookmarkIcon filled={bookmarked} size={14} />북마크
        </button>
      )}

      <ul className="lf-items" aria-label={`${label} 항목`}>
        {items.map((it, i) => (
          <li key={i}>
            <span className="nm">{it.name}</span>
            <input aria-label={`${it.name} 양`} value={it.amount ?? ""} placeholder="양"
              onChange={(e) => setItems((cur) => cur.map((x, j) => (j === i ? { ...x, amount: e.target.value || null } : x)))} />
            <button type="button" className="btn" aria-label={`${it.name} 삭제`}
              onClick={() => setItems((cur) => cur.filter((_, j) => j !== i))}>✕</button>
          </li>
        ))}
      </ul>

      <div className="lf-add">
        <label className="lf">
          <span>이름</span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </label>
        <label className="lf">
          <span>양</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />
        </label>
        <button type="button" className="btn" disabled={!name.trim()} onClick={() => addItem(name, amount)}>추가</button>
      </div>
      {suggestions.length > 0 && (
        <div className="lf-sugg" aria-label="추천 이름">
          {suggestions.map((s) => (
            <button key={s} type="button" className="btn" onClick={() => setName(s)}>{s}</button>
          ))}
        </div>
      )}

      {frequent.length > 0 && (
        <>
          <div className="sub">자주 먹은 것 · 누르면 추가</div>
          <div className="lf-sugg">
            {frequent.slice(0, 8).map((f) => (
              <button key={f.name} type="button" className="btn" onClick={() => addItem(f.name, f.amount)}>{f.name}</button>
            ))}
          </div>
        </>
      )}

      {kind === "meal" && <TagInput tags={tags} onTags={setTags} text={tagText} onText={setTagText} />}

      <label className="lf">
        <span>메모</span>
        <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>

      {tooEarly && <div role="alert" className="lf-err">{LOG_START_MSG}</div>}
      {error && <div role="alert" className="lf-err">{error}</div>}

      <div className="lf-actions">
        <button type="button" className="btn primary" disabled={items.length === 0 || !timeOk || tooEarly || busy} onClick={submit}>
          {initial ? "수정 저장" : "저장"}
        </button>
        {initial && onDelete && (
          <button type="button" className="btn danger" disabled={busy} onClick={remove}>{confirming ? "삭제 확인" : "삭제"}</button>
        )}
      </div>
    </div>
  );
}
