"use client";

import { useId, useRef } from "react";
import { addTags, TAG_SEP } from "../../lib/core/tags";

export interface TagInputProps {
  label?: string;
  tags: string[];
  onTags: (tags: string[]) => void;
  /** 아직 태그로 확정하지 않은 글자. 저장할 때 함께 넣도록 부모가 갖는다. */
  text: string;
  onText: (text: string) => void;
  /** 저장 버튼이 없는 곳에서 쓴다. 칸을 벗어나면 남은 글자를 태그로 확정한다. */
  commitOnBlur?: boolean;
}

export default function TagInput({ label = "태그", tags, onTags, text, onText, commitOnBlur }: TagInputProps) {
  const id = useId();
  // 한글 조합 중에 나누면 마지막 글자가 빠지거나 겹친다. 조합이 끝난 뒤에 나눈다.
  const composing = useRef(false);
  const enterPending = useRef(false);

  const commit = (value: string) => { onTags(addTags(tags, value)); onText(""); };
  const accept = (value: string) => {
    if (!composing.current && TAG_SEP.test(value)) commit(value);
    else onText(value);
  };

  return (
    <div className="lf">
      <label htmlFor={id}>{label}</label>
      {tags.length > 0 && (
        <ul className="lf-tags" aria-label={`${label} 목록`}>
          {tags.map((t) => (
            <li key={t}>
              <span className="nm">{t}</span>
              <button type="button" className="btn" aria-label={`${t} ${label} 삭제`}
                onClick={() => onTags(tags.filter((x) => x !== t))}>✕</button>
            </li>
          ))}
        </ul>
      )}
      <input id={id} value={text} placeholder="쉼표나 스페이스바로 구분" autoComplete="off" enterKeyHint="done"
        onChange={(e) => accept(e.target.value)}
        onBlur={(e) => { if (commitOnBlur && e.target.value.trim()) commit(e.target.value); }}
        onCompositionStart={() => { composing.current = true; enterPending.current = false; }}
        onCompositionEnd={(e) => {
          composing.current = false;
          if (enterPending.current) commit(e.currentTarget.value);
          else accept(e.currentTarget.value);
          enterPending.current = false;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || (composing.current && e.code === "Enter")) {
            if (composing.current) { enterPending.current = true; return; }
            e.preventDefault();
            if (text.trim()) commit(text);
          } else if (e.key === "Backspace" && text === "" && !composing.current && !e.repeat && tags.length > 0) {
            onTags(tags.slice(0, -1));
          }
        }} />
    </div>
  );
}
