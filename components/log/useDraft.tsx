"use client";

import { useEffect, useRef, useState } from "react";
import { readDraft, removeDraft, writeDraft, type DraftSlot } from "../../lib/drafts";

/**
 * 폼 입력을 임시 저장하고, 폼을 다시 열면 되돌린다.
 * value는 JSON으로 바꿀 수 있는 입력값 전체다. 처음 값과 다를 때만 저장한다.
 * slot은 폼이 살아 있는 동안 바뀌지 않아야 한다. null이면 임시 저장하지 않는다.
 */
export function useDraft<T>(slot: DraftSlot | null, value: T, restore: (v: T) => void) {
  const json = JSON.stringify(value);
  const [base] = useState(json);
  const [restored, setRestored] = useState(false);
  const ready = useRef(false);
  const latest = useRef({ slot, value, restore });
  latest.current = { slot, value, restore };

  // 서버가 그린 화면과 어긋나지 않도록 첫 그리기 뒤에 읽는다.
  useEffect(() => {
    const { slot, value, restore } = latest.current;
    if (!slot) return;
    if (!ready.current) {
      ready.current = true;
      const saved = readDraft<T>(slot);
      if (saved) { restore(saved); setRestored(true); return; }
    }
    if (json === base) removeDraft(slot); else writeDraft(slot, value);
  }, [json, base]);

  const clear = () => { if (slot) removeDraft(slot); setRestored(false); };
  return {
    /** 기록을 저장했거나 삭제했을 때 부른다. */
    clear,
    notice: restored && json !== base ? (
      <div className="lf-draft">
        <span>임시 저장한 내용을 불러왔습니다. 시각을 확인하세요.</span>
        <button type="button" className="btn" onClick={() => { clear(); restore(JSON.parse(base) as T); }}>임시 저장 지우기</button>
      </div>
    ) : null,
  };
}
