"use client";

import { useEffect, useRef, useState } from "react";
import { isSignedOutError } from "../../lib/supabase/auth-guard";
import TagInput from "./TagInput";

export interface DayTagsProps {
  load: () => Promise<string[]>;
  save: (tags: string[]) => Promise<void>;
  /** 저장하지 못했을 때. 날짜를 옮긴 뒤에도 알릴 수 있도록 부모가 표시한다. */
  onSaveError: () => void;
}

/** 하루에 붙이는 태그. 저장 버튼 없이 바꾸는 즉시 저장한다. 날짜마다 key를 달리해 새로 만든다. */
export default function DayTags({ load, save, onSaveError }: DayTagsProps) {
  // null이면 아직 읽지 못한 상태다. 이때 입력을 받으면 저장된 태그를 덮어쓴다.
  const [tags, setTags] = useState<string[] | null>(null);
  const [text, setText] = useState("");
  const [failed, setFailed] = useState(false);
  const saved = useRef<string[]>([]);
  const lastSave = useRef(0);
  const loadRef = useRef(load);

  useEffect(() => {
    let live = true;
    loadRef.current().then(
      (t) => { if (live) { saved.current = t; setTags(t); } },
      (e) => { if (live && !isSignedOutError(e)) { console.error(e); setFailed(true); } },
    );
    return () => { live = false; };
  }, []);

  const change = async (next: string[]) => {
    if (next.length === tags?.length) return; // 이미 있는 태그만 입력했다
    const n = ++lastSave.current;
    setTags(next);
    try {
      await save(next);
      saved.current = next;
    } catch (e) {
      if (isSignedOutError(e)) return;
      console.error(e);
      if (n === lastSave.current) setTags(saved.current);
      onSaveError();
    }
  };

  if (failed) return <div role="alert" className="lf-err daytags">날짜 태그를 불러오지 못했습니다. 화면을 새로고침하세요.</div>;
  if (!tags) return <div className="lf daytags" aria-busy="true">날짜 태그</div>;
  return (
    <div className="daytags">
      <TagInput label="날짜 태그" tags={tags} onTags={change} text={text} onText={setText} commitOnBlur />
    </div>
  );
}
