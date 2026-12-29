"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useId, useState } from "react";
import { normalizeName } from "../../lib/core/insights";
import { addExcludedFood, loadExcludedFoods, removeExcludedFood, type FoodList } from "../../lib/data/excluded-foods";
import { suggestNames } from "../../lib/data/log";
import { isSignedOutError, withAuth } from "../../lib/supabase/auth-guard";

const sorted = (foods: string[]) => [...foods].sort((a, b) => a.localeCompare(b, "ko"));

/** 연관성 화면의 카드 제목 */
const TITLES: Record<FoodList, string> = { high: "혈당을 많이 올린 음식", low: "혈당을 거의 올리지 않은 음식" };

/** 예외 음식 목록. 저장 버튼 없이 바꾸는 즉시 저장한다. names는 추천할 음식 이름이다. */
export default function ExcludedFoods({ sb, list, names }: { sb: SupabaseClient; list: FoodList; names: string[] }) {
  const titleId = useId();
  const [foods, setFoods] = useState<string[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    withAuth(sb, () => loadExcludedFoods(sb, list)).then(
      (f) => { if (live) setFoods(sorted(f)); },
      (e) => { if (live && !isSignedOutError(e)) { console.error(e); setFailed(true); } },
    );
    return () => { live = false; };
  }, [sb, list]);

  const run = async (save: () => Promise<void>, done: () => void, message: string) => {
    setBusy(true); setError(null);
    try {
      await withAuth(sb, save);
      done();
    } catch (e) {
      if (isSignedOutError(e)) return;
      console.error(e);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const add = (value: string) => {
    const name = normalizeName(value);
    if (!foods || busy || name === "") return;
    if (foods.includes(name)) { setText(""); return; }
    void run(() => addExcludedFood(sb, list, name), () => { setFoods(sorted([...foods, name])); setText(""); },
      "저장하지 못했습니다. 다시 시도하세요.");
  };
  const remove = (name: string) => {
    if (!foods) return;
    void run(() => removeExcludedFood(sb, list, name), () => setFoods(foods.filter((f) => f !== name)),
      "삭제하지 못했습니다. 다시 시도하세요.");
  };

  const suggestions = foods ? suggestNames(names.filter((n) => !foods.includes(n)), text) : [];

  return (
    <section className="card rankcard logform" aria-labelledby={titleId}>
      <div>
        <h2 id={titleId}>{TITLES[list]} 예외</h2>
        <div className="sub">여기에 넣은 음식은 연관성 화면의 &quot;{TITLES[list]}&quot; 목록에 나오지 않습니다. 기록한 이름과 똑같아야 합니다.</div>
      </div>
      {failed && <div role="alert" className="lf-err">예외 음식 목록을 불러오지 못했습니다. 화면을 새로고침하세요.</div>}
      {!failed && !foods && <div className="sub" aria-busy="true">불러오는 중…</div>}
      {foods && (
        <>
          <form className="ex-add" onSubmit={(e) => { e.preventDefault(); add(text); }}>
            <label className="lf">
              <span>음식 이름</span>
              <input value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
            </label>
            <button type="submit" className="btn" disabled={busy || !text.trim()}>추가</button>
          </form>
          {suggestions.length > 0 && (
            <div className="lf-sugg" role="group" aria-label="추천 이름">
              {suggestions.map((s) => <button key={s} type="button" className="btn" disabled={busy} onClick={() => add(s)}>{s}</button>)}
            </div>
          )}
          {error && <div role="alert" className="lf-err">{error}</div>}
          {foods.length === 0 ? <div className="sub">예외 음식이 없습니다.</div> : (
            <ul className="lf-tags" aria-label="예외 음식">
              {foods.map((f) => (
                <li key={f}>
                  <span className="nm">{f}</span>
                  <button type="button" className="btn" aria-label={`${f} 삭제`} disabled={busy} onClick={() => remove(f)}>✕</button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
