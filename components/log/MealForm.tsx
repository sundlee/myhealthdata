"use client";

import { useState } from "react";
import { isSignedOutError } from "../../lib/supabase/auth-guard";
import { LOG_START_MSG, suggestNames, type MealDraft } from "../../lib/data/log";
import { addTags } from "../../lib/core/tags";
import BookmarkIcon from "./BookmarkIcon";
import TagInput from "./TagInput";
import TimeField, { useTimeField } from "./TimeField";
import { useDraft } from "./useDraft";

type Item = { name: string; amount: string | null };

export interface MealFormProps {
  /** 새 기록의 종류, 또는 수정할 기록의 저장된 종류 */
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

export default function MealForm({ kind: savedKind, save, names, frequent, day, nowTick, initial, onSaved, onDelete }: MealFormProps) {
  const time = useTimeField({ initial: initial && toInput(initial.draft.eatenAt), day, nowTick });
  const [kind, setKind] = useState(savedKind);
  const [items, setItems] = useState<Item[]>(() => initial?.draft.items.map((i) => ({ ...i })) ?? []);
  const [note, setNote] = useState(initial?.draft.note ?? "");
  const [tags, setTags] = useState<string[]>(() => initial?.draft.tags ?? []);
  const [bookmarked, setBookmarked] = useState(initial?.draft.bookmarked ?? false);
  // 시각이 부정확한 지난 기록만 확인을 받는다.
  const imprecise = kind === "meal" && initial?.draft.timePrecise === false;
  const [confirmed, setConfirmed] = useState(false);
  const [tagText, setTagText] = useState("");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draft = useDraft(day ? { kind: savedKind, day, ...(initial ? { id: initial.id } : {}) } : null,
    { time: time.draft, items, note, tags, tagText, bookmarked, confirmed, name, amount, kind },
    (v) => {
      time.restore(v.time); setItems(v.items); setNote(v.note); setTags(v.tags); setTagText(v.tagText);
      setBookmarked(v.bookmarked); setConfirmed(v.confirmed); setName(v.name); setAmount(v.amount);
      setKind(v.kind ?? savedKind); // 종류를 저장하지 않던 때의 임시 저장에는 값이 없다.
    });

  const label = kind === "supplement" ? "약·영양제" : "식사";
  const suggestions = suggestNames(names, name);

  const addItem = (n: string, a: string | null) => {
    const trimmed = n.trim();
    if (!trimmed) return;
    setItems((cur) => [...cur, { name: trimmed, amount: a?.trim() ? a.trim() : null }]);
    setName(""); setAmount("");
  };

  const [confirming, setConfirming] = useState(false);

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await save({
        eatenAt: Date.parse(time.current() + ":00Z"), kind, note: note.trim() || null, items,
        ...(kind === "meal" ? { tags: addTags(tags, tagText), bookmarked } : {}),
        ...(initial ? { prevEatenAt: initial.draft.eatenAt } : {}),
        ...(imprecise && confirmed ? { timePrecise: true } : {}),
      }, initial?.id);
      draft.clear();
      if (!initial) {
        setItems([]); setNote(""); setTags([]); setTagText(""); setBookmarked(false); setName(""); setAmount(""); time.reset();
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
      {initial && (
        <div className="filters lf-kind" role="radiogroup" aria-label="종류">
          {([["meal", "식사"], ["supplement", "약·영양제"]] as const).map(([k, text]) => (
            <button key={k} type="button" role="radio" aria-checked={k === kind} onClick={() => setKind(k)}>{text}</button>
          ))}
        </div>
      )}
      <TimeField label="먹은 시각" field={time} />
      {imprecise && (
        <>
          <div className="sub">시각이 부정확한 기록입니다. 시각을 고치거나, 맞으면 아래 버튼을 누르고 저장하세요.</div>
          <button type="button" className={`btn${confirmed ? " primary" : ""}`} aria-pressed={confirmed}
            onClick={() => setConfirmed((c) => !c)}>이 시각이 정확함</button>
        </>
      )}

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

      {frequent.length > 0 && kind === savedKind && (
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

      {time.tooEarly && <div role="alert" className="lf-err">{LOG_START_MSG}</div>}
      {error && <div role="alert" className="lf-err">{error}</div>}

      <div className="lf-actions">
        <button type="button" className="btn primary" disabled={items.length === 0 || !time.ok || time.tooEarly || busy} onClick={submit}>
          {initial ? "수정 저장" : "저장"}
        </button>
        {initial && onDelete && (
          <button type="button" className="btn danger" disabled={busy} onClick={remove}>{confirming ? "삭제 확인" : "삭제"}</button>
        )}
      </div>
    </div>
  );
}
